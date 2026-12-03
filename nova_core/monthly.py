"""Monthly Sheet page: one row per member for a month, like the group's Excel sheet.

Feeds the entry grid, the start-of-month "paise bharna" sheet and the month-end financial
statement that are shared on the WhatsApp group.
"""

import frappe
from frappe import _
from frappe.utils import add_months, flt, get_first_day, getdate, today

from nova_core.gat import due_date, get_settings, sees_all


@frappe.whitelist()
def get_sheet(month=None):
	s = get_settings()
	month = get_first_day(month or today())
	next_month = add_months(month, 1)
	members = frappe.get_all(
		"Member",
		filters={"status": "Active", "join_date": ["<", next_month]},
		fields=["name", "member_name"],
		order_by="name",
	)
	payments = {
		p.member: p
		for p in frappe.get_all(
			"Monthly Payment",
			filters={"month": month, "docstatus": ["<", 2], "is_extra": 0},
			fields=["name", "member", "docstatus", "saving", "interest", "principal", "fine", "total", "payment_date", "payment_mode", "screenshot"],
		)
	}
	# extra EMI sent later in the month: approved ones count in the month's EMI, pending ones wait
	extra_paid, extra_waiting = {}, {}
	for x in frappe.get_all(
		"Monthly Payment",
		filters={"month": month, "docstatus": ["<", 2], "is_extra": 1},
		fields=["name", "member", "docstatus", "principal", "payment_date", "screenshot"],
		order_by="payment_date",
	):
		if x.docstatus == 1:
			extra_paid[x.member] = extra_paid.get(x.member, 0) + flt(x.principal)
		else:
			extra_waiting.setdefault(x.member, []).append(x)
	opening_rows = {}
	for r in frappe.get_all(
		"Monthly Payment Loan",
		filters={"parent": ["in", [p.name for p in payments.values()] or [""]]},
		fields=["parent", "outstanding"],
	):
		opening_rows[r.parent] = opening_rows.get(r.parent, 0) + flt(r.outstanding)

	# loans paid out during this month: no interest yet, but they are in the loan left at month end
	given = {}
	for ln in frappe.get_all(
		"Loan",
		filters=[["docstatus", "=", 1], ["disbursed_on", ">=", month], ["disbursed_on", "<", next_month]],
		fields=["member", "amount"],
	):
		given[ln.member] = given.get(ln.member, 0) + flt(ln.amount)

	rows = []
	for i, m in enumerate(members, 1):
		p = payments.get(m.name)
		if p:
			opening = opening_rows.get(p.name, 0)
			row = dict(
				saving=flt(p.saving), interest=flt(p.interest), emi=flt(p.principal), fine=flt(p.fine), total=flt(p.total),
				payment=p.name, state="paid" if p.docstatus == 1 else "draft", payment_date=p.payment_date, payment_mode=p.payment_mode,
				screenshot=p.screenshot,
			)
		else:
			opening = _opening_balance(m.name, month)
			row = dict(
				saving=flt(s.monthly_saving), interest=flt(opening * flt(s.interest_rate) / 100, 2), emi=0, fine=0,
				total=0, payment=None, state="pending", payment_date=None, payment_mode=None,
			)
		# like the group's sheets: loans given after the collection show up in next month's opening
		extra = extra_paid.get(m.name, 0)
		row.update(
			no=i, member=m.name, member_name=m.member_name, loan=opening, extra=extra,
			extra_waiting=extra_waiting.get(m.name, []),
			emi=row["emi"] + extra, total=row["total"] + extra, new_loan=given.get(m.name, 0),
			balance=opening - row["emi"] - extra + given.get(m.name, 0),
		)
		rows.append(row)

	return {
		"month": month,
		"due_date": due_date(month, s.due_day),
		"interest_rate": s.interest_rate,
		"monthly_saving": s.monthly_saving,
		"late_fine_first_day": s.late_fine_first_day,
		"late_fine_per_day": s.late_fine_per_day,
		"group_name": s.group_name,
		"rows": rows,
		"can_enter": bool({"Khajinadar", "System Manager"} & set(frappe.get_roles())),
		"sees_all": sees_all(),
	}


@frappe.whitelist()
def get_year(month=None):
	"""Every month's sheet of the gat year that holds `month` (the year starts in the month the
	group started, e.g. Sept to Aug), up to this month. Payment screenshots are left out."""
	month = getdate(get_first_day(month or today()))
	first = getdate(get_settings().group_start_date).month
	start = month.replace(month=first) if month.month >= first else month.replace(year=month.year - 1, month=first)
	this_month = getdate(get_first_day(today()))
	sheets = []
	for i in range(12):
		m = getdate(add_months(start, i))
		if m > this_month:
			break
		sheet = get_sheet(m)
		for r in sheet["rows"]:
			r.pop("screenshot", None)
			r.pop("extra_waiting", None)
		sheets.append(sheet)
	years, y = [], getdate(get_settings().group_start_date).replace(day=1)
	while y <= this_month:
		years.append(y)
		y = getdate(add_months(y, 12))
	# the rest of the year's full account, so the year PDF alone tells the whole story
	last = sheets[-1]["month"] if sheets else start
	year_end = add_months(start, 12)
	return {
		"start": start,
		"end": add_months(start, 11),
		"sheets": sheets,
		"years": years,
		"summary": month_summary(last),
		"month_totals": [month_summary(sh["month"]) for sh in sheets],
		"loans": loan_report(last),
		"expenses": frappe.get_all(
			"Group Expense",
			filters=[["date", ">=", start], ["date", "<", year_end]],
			fields=["date", "description", "amount"],
			order_by="date",
		),
		"exits": frappe.get_all(
			"Member Exit",
			filters=[["docstatus", "=", 1], ["exit_date", ">=", start], ["exit_date", "<", year_end]],
			fields=["member_name", "exit_date", "total_savings", "earnings_share", "loan_outstanding", "payable"],
			order_by="exit_date",
		),
	}


def loan_report(month=None):
	"""Every loan given up to the end of `month`: when, how much, and what came back, for the month,
	for the gat year that holds it and in all. Feeds the month and year loan reports."""
	month = getdate(get_first_day(month or today()))
	end = getdate(add_months(month, 1))
	first = getdate(get_settings().group_start_date).month
	start = month.replace(month=first) if month.month >= first else month.replace(year=month.year - 1, month=first)
	loans = frappe.get_all(
		"Loan",
		filters=[["docstatus", "=", 1], ["disbursed_on", "<", end]],
		fields=["name", "member", "member_name", "amount", "disbursed_on", "due_date"],
		order_by="disbursed_on, name",
	)
	paid = frappe.db.sql(
		"""select c.loan, p.month, c.principal, c.interest from `tabMonthly Payment Loan` c
		join `tabMonthly Payment` p on p.name = c.parent
		where p.docstatus = 1 and p.month < %s order by p.month""",
		end,
		as_dict=True,
	)
	by_loan = {}
	for r in paid:
		by_loan.setdefault(r.loan, []).append(r)
	for ln in loans:
		ln.update(emi_month=0, interest_month=0, emi_year=0, interest_year=0, repaid=0, interest=0, before_year=0, closed_in=None)
		for r in by_loan.get(ln.name, []):
			m = getdate(r.month)
			ln.repaid += flt(r.principal)
			ln.interest += flt(r.interest)
			if m == month:
				ln.emi_month += flt(r.principal)
				ln.interest_month += flt(r.interest)
			if m >= start:
				ln.emi_year += flt(r.principal)
				ln.interest_year += flt(r.interest)
			else:
				ln.before_year += flt(r.principal)
			if ln.closed_in is None and ln.repaid >= flt(ln.amount):
				ln.closed_in = m
		ln.balance = flt(ln.amount) - ln.repaid
	return {"month": month, "start": start, "end": getdate(add_months(start, 11)), "loans": loans}


def _opening_balance(member, month):
	"""Principal outstanding on loans that pay interest this month (given before the month)."""
	return flt(
		frappe.db.get_value(
			"Loan", {"member": member, "status": "Active", "disbursed_on": ["<", month]}, [{"SUM": "outstanding"}]
		)
	)


@frappe.whitelist()
def save_row(member, month, emi=0, payment_date=None, payment_mode="UPI"):
	"""Record and verify one member's payment for the month in one step (data-entry users only)."""
	frappe.only_for(("Khajinadar", "System Manager"))
	month = get_first_day(month)
	emi = flt(emi)
	if emi < 0:
		frappe.throw(_("EMI cannot be negative"))

	loans = frappe.get_all(
		"Loan",
		filters={"member": member, "status": "Active", "disbursed_on": ["<", month]},
		fields=["name", "outstanding"],
		order_by="due_date",
	)
	if emi > sum(flt(l.outstanding) for l in loans):
		frappe.throw(_("EMI is more than the loan balance"))

	# spread the EMI over the member's loans, the one closing first gets paid first
	rows, left = [], emi
	for l in loans:
		take = min(left, flt(l.outstanding))
		rows.append({"loan": l.name, "principal": take})
		left -= take

	doc = frappe.get_doc(
		doctype="Monthly Payment",
		member=member,
		month=month,
		payment_date=payment_date or today(),
		payment_mode=payment_mode,
		loans=rows,
	)
	doc.insert()
	doc.submit()
	return doc.name


@frappe.whitelist()
def undo_row(payment):
	"""Cancel a wrongly entered payment so the row can be entered again."""
	frappe.only_for(("Khajinadar", "System Manager"))
	frappe.get_doc("Monthly Payment", payment).cancel()


@frappe.whitelist()
def approve_row(payment):
	"""Approve a payment a member entered (checks done by the approver looking at the screenshot)."""
	frappe.only_for(("Khajinadar", "System Manager"))
	frappe.get_doc("Monthly Payment", payment).submit()


@frappe.whitelist()
def month_summary(month=None):
	"""Group totals at the end of a month, the "Total Summary" card shared on the WhatsApp group:
	what came in (shares, interest, penalty) equals where it is (loans out, cash, expenses)."""
	s = get_settings()
	month = get_first_day(month or today())
	end = add_months(month, 1)

	def total(sql, *args):
		return flt(frappe.db.sql(sql, args)[0][0])

	paid = "from `tabMonthly Payment` where docstatus=1 and month < %s"
	shares = total(f"select sum(saving) {paid}", end)
	interest = total(f"select sum(interest) {paid}", end)
	fine = total(f"select sum(fine) {paid}", end)
	repaid = total(f"select sum(principal) {paid}", end)
	given = total("select sum(amount) from tabLoan where docstatus=1 and disbursed_on < %s", end)
	from_cash = total("select sum(amount) from tabLoan where docstatus=1 and disbursed_on < %s and is_opening=0", end)
	expense = total("select sum(amount) from `tabGroup Expense` where date < %s", end)
	exits = total("select sum(payable) from `tabMember Exit` where docstatus=1 and exit_date < %s", end)
	opening_savings = total("select sum(opening_savings) from tabMember")
	return {
		"month": month,
		"shares": shares + opening_savings,
		"interest": interest + flt(s.opening_earnings),
		"fine": fine,
		"loan": given - repaid,
		"cash": flt(s.opening_cash) + shares + interest + fine + repaid - from_cash - expense - exits,
		"expense": expense,
		"exits": exits,
	}
