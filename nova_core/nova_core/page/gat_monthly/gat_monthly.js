// Monthly Sheet: the group's Excel sheet as a page.
//   Entry        - Nitin / Mayuri tick each member's payment as the money reaches Ratnakar
//   Paise Bharna - start-of-month sheet for the WhatsApp group (what each member has to pay)
//   Statement    - month-end financial statement for the WhatsApp group
// Sheets open as a picture first, then copy / download from there; pictures, PDF and the sheet specs
// come from the phone app's sheetExport.js (gat_sheets.bundle.js), so desk and phone match.

const API = "nova_core.monthly";
const num = (v) => Math.round(v || 0).toLocaleString("en-IN");
const esc = (v) => frappe.utils.escape_html(v == null ? "" : String(v));

frappe.pages["gat-monthly"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({ parent: wrapper, title: __("Monthly Sheet"), single_column: true });
	frappe.require("gat_sheets.bundle.js", () => new GatMonthly(page));
};

class GatMonthly {
	constructor(page) {
		this.page = page;
		this.month = moment().startOf("month");
		this.tab = null;
		this.$body = $(`<div class="gm"></div>`).appendTo(page.body);
		this.add_style();
		this.$body.on("click", "[data-month]", (e) => {
			this.month.add(+e.currentTarget.dataset.month, "months");
			this.load();
		});
		this.$body.on("click", "[data-tab]", (e) => {
			this.tab = e.currentTarget.dataset.tab;
			this.draw();
		});
		this.$body.on("click", "[data-save]", (e) => this.save(e.currentTarget.closest("tr")));
		this.$body.on("click", "[data-undo]", (e) => this.undo(e.currentTarget.dataset.undo));
		this.$body.on("click", "[data-approve]", (e) => {
			const btn = e.currentTarget;
			const payment = btn.dataset.approve;
			const r = this.data.rows.find((x) => x.payment === payment);
			const x = r ? null : this.data.rows.flatMap((y) => (y.extra_waiting || []).map((w) => ({ ...w, member_name: y.member_name }))).find((w) => w.name === payment);
			const lines = r
				? [[__("Member"), r.member_name], [__("Month"), this.month.format("MMMM YYYY")],
					...[["Saving", r.saving], ["Loan interest", r.interest], ["EMI", r.emi], ["Late fine", r.fine]].filter(([, v]) => v).map(([k, v]) => [__(k), `₹${num(v)}`]),
					[__("Total"), `₹${num(r.total)}`], [__("Paid On"), frappe.datetime.str_to_user(r.payment_date)]]
				: [[__("Member"), x ? x.member_name : ""], [__("Month"), this.month.format("MMMM YYYY") + " · " + __("Extra EMI")],
					[__("EMI"), `₹${num(x ? x.principal : 0)}`], [__("Paid On"), x ? frappe.datetime.str_to_user(x.payment_date) : ""]];
			gat.confirm({
				title: __("Has this money reached the account?"),
				lines,
				note: __("Check the screenshot and the bank / UPI app first. Approve only if the full amount has arrived. After approval it goes into the member's khata and the group account."),
				ok: __("Yes, money received – Approve"),
			}).then((yes) => {
				if (!yes) return;
				btn.disabled = true;
				frappe
					.xcall(`${API}.approve_row`, { payment })
					.then(() => {
						frappe.show_alert({ message: __("Approved"), indicator: "green" });
						this.load();
					})
					.catch(() => (btn.disabled = false));
			});
		});
		this.$body.on("click", "[data-open]", (e) => frappe.set_route("Form", "Monthly Payment", e.currentTarget.dataset.open));
		this.$body.on("input change", ".gm-entry input, .gm-entry select", (e) => this.preview(e.target.closest("tr")));
		this.$body.on("click", "[data-image]", (e) => this.image(e.currentTarget.dataset.image));
		this.load();
	}

	load() {
		this.$body.html(`<div class="gm-loading">${__("Loading…")}</div>`);
		frappe.xcall(`${API}.get_sheet`, { month: this.month.format("YYYY-MM-DD") }).then((d) => {
			this.data = d;
			if (!this.tab) this.tab = d.can_enter ? "entry" : "demand";
			this.draw();
		});
	}

	draw() {
		const d = this.data;
		const tabs = [
			d.can_enter && ["entry", "✍️", __("Entry")],
			["demand", "📢", __("Paise Bharna")],
			["statement", "📄", __("Statement")],
		].filter(Boolean);
		const body = { entry: () => this.entry(), demand: () => this.demand(), statement: () => this.statement() }[this.tab]();
		this.$body.html(`
			<div class="gm-bar">
				<div class="gm-month">
					<button data-month="-1">‹</button>
					<b>${esc(this.month.format("MMMM YYYY"))}</b>
					<button data-month="1">›</button>
				</div>
				<div class="gm-tabs">${tabs
					.map(([k, ic, l]) => `<button class="${this.tab === k ? "on" : ""}" data-tab="${k}">${ic} ${esc(l)}</button>`)
					.join("")}</div>
			</div>
			${body}`);
	}

	// ------------------------------------------------------------ entry

	entry() {
		const d = this.data;
		const today = frappe.datetime.get_today();
		const done = d.rows.filter((r) => r.state === "paid");
		const sent = d.rows.filter((r) => r.state === "draft").length;
		const got = done.reduce((a, r) => a + r.total, 0);
		const rows = d.rows
			.map((r) => {
				if (r.state === "paid")
					return `<tr class="paid">
					<td>${r.no}</td><td><b>${esc(r.member_name)}</b></td><td>${num(r.loan)}</td><td>${num(r.interest)}</td>
					<td>${num(r.saving)}</td><td>${num(r.emi)}</td>
					<td>${esc(frappe.datetime.str_to_user(r.payment_date))} · ${esc(__(r.payment_mode || ""))}</td>
					<td class="${r.fine ? "red" : ""}">${num(r.fine)}</td><td><b>${num(r.total)}</b></td>
					<td><span class="gm-ok">✔ ${__("Paid")}</span>
						<button class="gm-link" data-undo="${esc(r.payment)}" title="${esc(__("Undo"))}">↺</button></td></tr>`;
				if (r.state === "draft")
					return `<tr class="sent">
					<td>${r.no}</td><td><b>${esc(r.member_name)}</b></td><td>${num(r.loan)}</td><td>${num(r.interest)}</td>
					<td>${num(r.saving)}</td><td>${num(r.emi)}</td>
					<td>${esc(frappe.datetime.str_to_user(r.payment_date))} ${
						r.screenshot ? `· <a href="${esc(r.screenshot)}" target="_blank">🖼 ${__("Screenshot")}</a>` : ""
					}</td>
					<td class="${r.fine ? "red" : ""}">${num(r.fine)}</td><td><b>${num(r.total)}</b></td>
					<td>${
						d.can_enter
							? `<button class="gm-btn" data-approve="${esc(r.payment)}">✔ ${__("Approve")}</button>
								<button class="gm-link" data-open="${esc(r.payment)}" title="${esc(__("Open"))}">↗</button>`
							: `<span class="muted">⏳ ${__("Waiting")}</span>`
					}</td></tr>`;
				return `<tr class="gm-entry" data-member="${esc(r.member)}" data-loan="${r.loan}" data-interest="${r.interest}" data-saving="${r.saving}">
					<td>${r.no}</td><td><b>${esc(r.member_name)}</b></td><td>${num(r.loan)}</td><td>${num(r.interest)}</td><td>${num(r.saving)}</td>
					<td><input type="number" min="0" max="${r.loan}" step="1" class="emi" value="" placeholder="0" ${r.loan ? "" : "disabled"}></td>
					<td class="gm-when"><input type="date" class="date" value="${today}">
</td>
					<td class="fine">0</td><td class="total"><b>0</b></td>
					<td><button class="gm-btn" data-save>✔ ${__("Save")}</button></td></tr>`;
			})
			.join("");
		setTimeout(() => this.$body.find("tr.gm-entry").each((_, tr) => this.preview(tr)));
		return `
			<div class="gm-summary">
				<div><span>${__("Paid")}</span><b>${done.length} / ${d.rows.length}</b></div>
				<div><span>${__("Waiting for approval")}</span><b>${sent}</b></div>
				<div><span>${__("Collected")}</span><b>₹${num(got)}</b></div>
				<div><span>${__("Last date")}</span><b>${esc(frappe.datetime.str_to_user(d.due_date))}</b></div>
				<div><span>${__("Fine after last date")}</span><b>₹${num(d.late_fine_first_day)} + ₹${num(d.late_fine_per_day)}/${__("day")}</b></div>
			</div>
			<div class="gm-card"><table class="gm-table">
				<thead><tr><th>${__("No")}</th><th>${__("Name")}</th><th>${__("Balance Loan")}</th><th>${__("Interest")}</th>
					<th>${__("Monthly")}</th><th>${__("EMI")}</th><th>${__("Paid On")}</th><th>${__("Fine")}</th><th>${__("Total")}</th><th></th></tr></thead>
				<tbody>${rows}</tbody>
			</table></div>
			<p class="muted gm-hint">${__("Blue rows: members sent a payment. Check the screenshot and the money, then Approve. If someone paid on UPI but did not send it in the app, type the EMI and press Save. Fine is added by itself.")}</p>`;
	}

	preview(tr) {
		const d = this.data;
		const $tr = $(tr);
		const late = frappe.datetime.get_day_diff($tr.find(".date").val(), d.due_date);
		const fine = late > 0 ? d.late_fine_first_day + d.late_fine_per_day * (late - 1) : 0;
		const total = +$tr.data("saving") + +$tr.data("interest") + (+$tr.find(".emi").val() || 0) + fine;
		$tr.find(".fine").text(num(fine)).toggleClass("red", fine > 0);
		$tr.find(".total b").text(num(total));
	}

	async save(tr) {
		const $tr = $(tr);
		const r = this.data.rows.find((x) => x.member === $tr.data("member"));
		const emi = +$tr.find(".emi").val() || 0;
		const yes = await gat.confirm({
			title: __("Record this UPI payment?"),
			lines: [[__("Member"), r.member_name], [__("Month"), this.month.format("MMMM YYYY")],
				[__("Paid On"), frappe.datetime.str_to_user($tr.find(".date").val())],
				[__("Saving"), `₹${num(r.saving)}`], ...(r.interest ? [[__("Loan interest"), `₹${num(r.interest)}`]] : []),
				...(emi ? [[__("EMI"), `₹${num(emi)}`]] : []), ...(+$tr.find(".fine").text().replace(/,/g, "") ? [[__("Late fine"), `₹${$tr.find(".fine").text()}`]] : []),
				[__("Total received"), `₹${$tr.find(".total b").text()}`]],
			note: __("Save only after checking that this amount has reached the bank / UPI account. It is entered as paid and approved."),
			ok: __("Yes, money received – Save"),
		});
		if (!yes) return;
		const $btn = $tr.find("[data-save]").prop("disabled", true);
		frappe
			.xcall(`${API}.save_row`, {
				member: $tr.data("member"),
				month: this.month.format("YYYY-MM-DD"),
				emi: +$tr.find(".emi").val() || 0,
				payment_date: $tr.find(".date").val(),
				payment_mode: "UPI",
			})
			.then(() => {
				frappe.show_alert({ message: __("Saved"), indicator: "green" });
				this.load();
			})
			.catch(() => $btn.prop("disabled", false));
	}

	undo(payment) {
		const r = this.data.rows.find((x) => x.payment === payment) || {};
		gat.confirm({
			title: __("Cancel this payment?"),
			lines: [[__("Member"), r.member_name], [__("Month"), this.month.format("MMMM YYYY")], [__("Total"), `₹${num(r.total)}`]],
			note: __("The payment is cancelled and taken out of the member's khata and the group account. The row opens again for entry."),
			ok: __("Yes, cancel payment"),
			danger: true,
		}).then((yes) => yes && frappe.xcall(`${API}.undo_row`, { payment }).then(() => this.load()));
	}

	// ------------------------------------------------------------ shared sheets

	demand_spec() {
		return gat.sheets.demandSpec(this.data);
	}

	statement_spec(d = this.data) {
		return gat.sheets.statementSpec(d);
	}

	sheet_html(spec, kind) {
		const cell = (v, i) => {
			const [, align, , color, bg] = spec.cols[i];
			const txt = typeof v === "number" ? num(v) : esc(v);
			return `<td class="${align}" style="${color ? `color:${color};` : ""}${bg ? `background:${bg};` : ""}">${txt}</td>`;
		};
		return `
			<div class="gm-actions">
				<button class="gm-btn" data-image="one">👁 ${__("View sheet")}</button>
				<button class="gm-btn ghost" data-image="month">📅 ${__("Whole month (both sheets)")}</button>
				<button class="gm-btn ghost" data-image="year">📆 ${__("Whole year (all statements)")}</button>
				<button class="gm-btn ghost" data-image="monthend">📄 ${__("Statement + Total Summary")}</button>
				<button class="gm-btn ghost" data-image="summary">🧾 ${__("Total Summary")}</button>
				<button class="gm-btn ghost" data-image="loans">💰 ${__("Loan Report")}</button>
			</div>
			<div class="gm-card gm-sheet">
				<div class="gm-sheet-title">${esc(spec.title)}</div>
				${spec.subtitle ? `<div class="gm-sheet-sub">${esc(spec.subtitle)}</div>` : ""}
				${spec.meta ? `<div class="gm-sheet-meta">${spec.meta.map((m) => `<span>${esc(m)}</span>`).join("")}</div>` : ""}
				<table class="gm-table sheet">
					<thead><tr>${spec.cols.map(([l, a]) => `<th class="${a}">${esc(l)}</th>`).join("")}</tr></thead>
					<tbody>${spec.rows.map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("")}</tbody>
					<tfoot><tr>${spec.total.map((v, i) => `<td class="${spec.cols[i][1]}">${typeof v === "number" ? num(v) : esc(v)}</td>`).join("")}</tr></tfoot>
				</table>
				<div class="gm-sheet-note">${esc(spec.note)}</div>
			</div>`;
	}

	demand() {
		return this.sheet_html(this.demand_spec(), "demand");
	}

	statement() {
		return this.sheet_html(this.statement_spec(), "statement");
	}

	// ------------------------------------------------------------ image

	// open the sheet as a picture first; copy / download only from there
	//   one = the sheet on screen, month = Paise Bharna + Statement together
	//   year = the gat year's total + every month's statement (picture: the total; Excel: all tabs)
	image(which) {
		if (which === "year") {
			const label = (d) => `${moment(d).format("MMM YYYY")} – ${moment(d).add(11, "months").format("MMM YYYY")}`;
			const load = (at) =>
				frappe.xcall(`${API}.get_year`, { month: at }).then((y) => {
					const specs = this.year_specs(y);
					return { specs, pics: [specs[0]], name: specs[0].file, title: __("Whole year") + " · " + label(y.start), years: y.years, start: y.start };
				});
			return load(this.month.format("YYYY-MM-DD")).then((v) =>
				this.show(v, { options: v.years.map((d) => ({ value: d, label: label(d), on: d === v.start })), load })
			);
		}
		const at = this.month.format("YYYY-MM-DD");
		const ym = this.month.format("YYYY-MM");
		if (which === "loans")
			return frappe.xcall("nova_core.mobile.loan_report", { month: at }).then((r) => {
				const specs = gat.sheets.loanSpecs(r);
				this.show({ specs, pics: specs, name: specs[0].file, title: __("Loan Report") + " · " + this.month.format("MMMM YYYY"),
					note: __("Page 1: this month. Page 2: the whole gat year.") });
			});
		const total = which === "one" ? Promise.resolve(null) : frappe.xcall("nova_core.monthly.month_summary", { month: at }).then(gat.sheets.summarySpec);
		return total.then((card) => {
			const specs = which === "summary" ? [card] : which === "month" ? [this.demand_spec(), this.statement_spec(), card]
				: which === "monthend" ? [this.statement_spec(), card]
				: [this.tab === "statement" ? this.statement_spec() : this.demand_spec()];
			this.show({
				specs, pics: specs,
				name: which === "month" ? `gat-${ym}` : which === "monthend" ? `month-end-${ym}` : specs[0].file,
				title: which === "month" ? __("Whole month") + " · " + this.month.format("MMMM YYYY")
					: which === "monthend" ? __("Statement + Total Summary") + " · " + this.month.format("MMMM YYYY") : specs[0].title,
			});
		});
	}

	year_specs(y) {
		return gat.sheets.yearSpecs(y);
	}

	// one dialog: picture of view.pics; image / Excel / PDF / copy of the view on screen.
	// Picking another year loads it into the same dialog.
	paint(view) {
		return new Promise((ok) =>
			gat.sheets.imageBlob(view.pics).then((blob) => {
				view.blob = blob;
				view.url = URL.createObjectURL(blob);
				ok(view);
			})
		);
	}

	show(view, years) {
		let v = view;
		const d = new frappe.ui.Dialog({
			title: v.title,
			size: "extra-large",
			fields: [{ fieldtype: "HTML", fieldname: "img" }],
			primary_action_label: "⬇ " + __("Download image"),
			primary_action: () => this.download(v.blob, `${v.name}.png`),
			secondary_action_label: "📊 " + __("Download Excel"),
			secondary_action: () =>
				frappe.xcall("nova_core.excel.sheet_xlsx", { specs: v.specs }).then((b64) => {
					const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
					this.download(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${v.name}.xlsx`);
				}),
		});
		const $w = d.fields_dict.img.$wrapper;
		$w.html(`${years ? `<select class="form-control gm-year" style="max-width:260px;margin-bottom:10px">${years.options
			.map((o) => `<option value="${o.value}" ${o.on ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>
			<div class="text-muted small" style="margin-bottom:8px">${__("Share, PDF and Excel have the whole year: summary, month-wise hisaab, every loan, expenses and every month.")}</div>` : ""}
			${v.note ? `<div class="text-muted small" style="margin-bottom:8px">${esc(v.note)}</div>` : ""}
			<div style="max-height:60vh;overflow:auto;border:1px solid var(--border-color);border-radius:10px">
			<img class="gm-pic" style="display:block;width:100%"></div>`);
		const put = (next) => {
			if (v !== next && v.url) URL.revokeObjectURL(v.url); // the first paint fills the same view
			v = next;
			d.set_title(v.title);
			$w.find(".gm-pic").attr("src", v.url);
		};
		if (years)
			$w.find(".gm-year").on("change", (e) => {
				e.target.disabled = true;
				years.load(e.target.value).then((n) => this.paint(n)).then(put).finally(() => (e.target.disabled = false));
			});
		d.add_custom_action("📄 " + __("Download PDF"), () => gat.sheets.pdfBlob(v.specs).then((b) => this.download(b, `${v.name}.pdf`)));
		if (navigator.clipboard && window.ClipboardItem)
			d.add_custom_action("📋 " + __("Copy for WhatsApp"), () =>
				navigator.clipboard
					.write([new ClipboardItem({ "image/png": v.blob })])
					.then(() => frappe.show_alert({ message: __("Image copied. Paste it in the WhatsApp group."), indicator: "green" }))
			);
		d.onhide = () => v.url && URL.revokeObjectURL(v.url);
		this.paint(v).then((n) => {
			put(n);
			d.show();
		});
	}

	download(blob, file) {
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = file;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	}

	// ------------------------------------------------------------ style

	add_style() {
		if (document.getElementById("gm-style")) return;
		$(`<style id="gm-style">
			.gm { padding: 4px 0 30px; font-size: 13px; }
			.gm .muted { color: var(--text-muted); }
			.gm-loading { padding: 40px; text-align: center; color: var(--text-muted); }
			.gm-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
			.gm-month { display: flex; align-items: center; gap: 10px; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: 12px; padding: 4px; }
			.gm-month b { min-width: 130px; text-align: center; font-size: 15px; }
			.gm-month button { border: 0; background: var(--control-bg); width: 30px; height: 30px; border-radius: 8px; font-size: 18px; cursor: pointer; }
			.gm-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
			.gm-tabs button { border: 1px solid var(--border-color); background: var(--card-bg); border-radius: 999px; padding: 6px 14px; font-weight: 700; cursor: pointer; color: var(--text-muted); }
			.gm-tabs button.on { background: #14532d; border-color: #14532d; color: #fff; }
			.gm-summary { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
			.gm-summary > div { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: 14px; padding: 10px 14px; border-left: 4px solid #16a34a; }
			.gm-summary span { display: block; font-size: 11.5px; color: var(--text-muted); font-weight: 600; }
			.gm-summary b { font-size: 18px; }
			.gm-card { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: 16px; padding: 6px; overflow-x: auto; }
			.gm-table { width: 100%; border-collapse: collapse; }
			.gm-table th { background: #15803d; color: #fff; font-weight: 700; padding: 9px 10px; text-align: left; white-space: nowrap; font-size: 12px; letter-spacing: .3px; }
			.gm-table th:first-child { border-radius: 10px 0 0 0; } .gm-table th:last-child { border-radius: 0 10px 0 0; }
			.gm-table td { padding: 8px 10px; border-bottom: 1px solid var(--border-color); white-space: nowrap; }
			.gm-table tbody tr:nth-child(even) td { background: color-mix(in srgb, #16a34a 4%, transparent); }
			.gm-table tr.sent td { background: color-mix(in srgb, #0284c7 8%, transparent) !important; }
			.gm-table tr.paid td { background: color-mix(in srgb, #16a34a 9%, transparent) !important; }
			.gm-table td.r, .gm-table th.r { text-align: right; } .gm-table td.c, .gm-table th.c { text-align: center; }
			.gm-table td.red { color: #dc2626; font-weight: 700; }
			.gm-table input, .gm-table select { height: 30px; border: 1px solid var(--border-color); border-radius: 8px; padding: 0 8px; background: var(--control-bg); }
			.gm-table input.emi { width: 90px; text-align: right; }
			.gm-when { display: flex; gap: 6px; }
			.gm-table tfoot td { font-weight: 800; background: #dcfce7; color: #14532d; }
			.gm-btn { border: 0; border-radius: 10px; padding: 6px 12px; font-weight: 700; background: #16a34a; color: #fff; cursor: pointer; }
			.gm-btn:hover { background: #14532d; } .gm-btn[disabled] { opacity: .5; }
			.gm-btn.ghost { background: var(--control-bg); color: var(--text-color); }
			.gm-link { border: 0; background: none; color: var(--text-muted); cursor: pointer; font-size: 15px; }
			.gm-ok { color: #16a34a; font-weight: 800; }
			.gm-hint { margin-top: 10px; }
			.gm-actions { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
			.gm-sheet { padding: 18px; }
			.gm-sheet-title { text-align: center; font-size: 22px; font-weight: 800; color: #14532d; }
			.gm-sheet-sub { text-align: center; font-weight: 700; color: #16a34a; margin-top: 2px; }
			.gm-sheet-meta { display: flex; justify-content: center; gap: 22px; margin: 8px 0 12px; color: #b45309; font-weight: 700; flex-wrap: wrap; }
			.gm-sheet .gm-table { margin-top: 10px; }
			.gm-sheet-note { margin-top: 10px; color: var(--text-muted); font-size: 12px; }
			@media (max-width: 700px) { .gm-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
		</style>`).appendTo(document.head);
	}
}
