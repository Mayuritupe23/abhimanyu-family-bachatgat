// The phone app's sheet pictures / PDF / spec builders, shared with the desk Monthly Sheet page,
// so both draw the same Paise Bharna, Statement, Total Summary and Loan Report.
import * as sheets from "../../../frontend/src/sheetExport.js";

frappe.provide("gat");
gat.sheets = sheets;
