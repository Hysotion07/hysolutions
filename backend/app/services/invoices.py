from __future__ import annotations

import io
from datetime import datetime, timezone
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.core.security import utc_now
from app.db.utils import next_sequence


def _format_money(amount: float, currency: str = "INR") -> str:
    symbol = "INR " if currency.upper() == "INR" else f"{currency.upper()} "
    return f"{symbol}{float(amount):,.2f}"


def generate_invoice_pdf_bytes(
    invoice: dict[str, Any],
    business: dict[str, Any],
    customer: dict[str, Any] | None = None,
) -> bytes:
    """Render a crisp, branded Material-style PDF invoice/receipt using ReportLab."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=f"Invoice {invoice.get('invoice_number', '')}",
    )

    indigo = colors.HexColor("#3F51B5")
    ink = colors.HexColor("#1B1C28")
    muted = colors.HexColor("#5C5F73")
    surface = colors.HexColor("#F3F4FC")
    border = colors.HexColor("#DCE0F2")

    styles = getSampleStyleSheet()
    brand_style = ParagraphStyle("Brand", parent=styles["Heading1"], textColor=indigo, fontSize=20, spaceAfter=2)
    title_style = ParagraphStyle("InvTitle", parent=styles["Heading2"], textColor=ink, fontSize=14, alignment=2)
    body_style = ParagraphStyle("Body", parent=styles["Normal"], textColor=ink, fontSize=9.5, leading=13)
    muted_style = ParagraphStyle("Muted", parent=styles["Normal"], textColor=muted, fontSize=8.5, leading=12)

    currency = str(invoice.get("currency", business.get("currency", "INR")))
    story: list[Any] = []

    company_name = str(business.get("company_name", "HY Solution"))
    company_lines = [company_name, str(business.get("address", "")), str(business.get("email", ""))]
    if business.get("phone"):
        company_lines.append(str(business["phone"]))
    if business.get("gstin"):
        company_lines.append(f"GSTIN: {business['gstin']}")

    inv_status = str(invoice.get("status", "issued")).upper()
    inv_no = str(invoice.get("invoice_number", ""))
    issue_date = invoice.get("issue_date") or invoice.get("created_at") or utc_now()
    if isinstance(issue_date, datetime):
        issue_date_str = issue_date.astimezone(timezone.utc).strftime("%Y-%m-%d")
    else:
        issue_date_str = str(issue_date)[:10]

    header_table = Table(
        [
            [
                Paragraph(company_name, brand_style),
                Paragraph(f"TAX INVOICE<br/><font size=10 color='#5C5F73'>{inv_no}</font>", title_style),
            ],
            [
                Paragraph("<br/>".join(x for x in company_lines[1:] if x), muted_style),
                Paragraph(f"Date: {issue_date_str}<br/>Status: <b>{inv_status}</b>", ParagraphStyle("RightMuted", parent=muted_style, alignment=2)),
            ],
        ],
        colWidths=[100 * mm, 74 * mm],
    )
    header_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 1), (-1, 1), 1.5, indigo),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
            ]
        )
    )
    story.append(header_table)
    story.append(Spacer(1, 10 * mm))

    cust_name = (customer or {}).get("full_name") or invoice.get("customer_name") or "Valued Customer"
    cust_email = (customer or {}).get("email") or invoice.get("customer_email") or ""
    cust_company = (customer or {}).get("company_name") or invoice.get("customer_company") or ""
    cust_address = (customer or {}).get("address") or ""
    cust_lines = [f"<b>Bill To:</b>", cust_name]
    if cust_company:
        cust_lines.append(cust_company)
    if cust_email:
        cust_lines.append(cust_email)
    if cust_address:
        cust_lines.append(cust_address)

    meta_lines = []
    if invoice.get("due_date"):
        meta_lines.append(f"<b>Due Date:</b> {str(invoice['due_date'])[:10]}")
    if invoice.get("project_code"):
        meta_lines.append(f"<b>Project:</b> {invoice['project_code']}")
    if invoice.get("payment_reference"):
        meta_lines.append(f"<b>Payment Ref:</b> {invoice['payment_reference']}")

    bill_table = Table(
        [
            [
                Paragraph("<br/>".join(cust_lines), body_style),
                Paragraph("<br/>".join(meta_lines) or "&nbsp;", ParagraphStyle("BillRight", parent=body_style, alignment=2)),
            ]
        ],
        colWidths=[100 * mm, 74 * mm],
    )
    bill_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), surface),
                ("BOX", (0, 0), (-1, -1), 0.75, border),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.append(bill_table)
    story.append(Spacer(1, 8 * mm))

    item_rows = [["Description", "Qty", "Unit Price", "Amount"]]
    for item in invoice.get("items", []):
        qty = float(item.get("quantity", 1))
        unit_price = float(item.get("unit_price", 0))
        line_total = float(item.get("amount", qty * unit_price))
        item_rows.append(
            [
                Paragraph(str(item.get("description", "Digital Service")), body_style),
                f"{qty:g}",
                _format_money(unit_price, currency),
                _format_money(line_total, currency),
            ]
        )
    if len(item_rows) == 1:
        item_rows.append(["Digital Service", "1", _format_money(invoice.get("subtotal", 0), currency), _format_money(invoice.get("subtotal", 0), currency)])

    items_table = Table(item_rows, colWidths=[94 * mm, 16 * mm, 32 * mm, 32 * mm], repeatRows=1)
    items_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), indigo),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("ALIGN", (0, 0), (0, -1), "LEFT"),
                ("GRID", (0, 0), (-1, -1), 0.4, border),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, surface]),
            ]
        )
    )
    story.append(items_table)
    story.append(Spacer(1, 6 * mm))

    subtotal = float(invoice.get("subtotal", 0))
    discount = float(invoice.get("discount_amount", 0))
    tax_rate = float(invoice.get("tax_rate_percent", 0))
    tax_amount = float(invoice.get("tax_amount", 0))
    total = float(invoice.get("total_amount", subtotal - discount + tax_amount))
    amount_paid = float(invoice.get("amount_paid", 0))
    balance_due = max(0.0, round(total - amount_paid, 2))

    totals_rows = [["Subtotal", _format_money(subtotal, currency)]]
    if discount > 0:
        totals_rows.append(["Discount", f"-{_format_money(discount, currency)}"])
    totals_rows.append([f"Tax ({tax_rate:g}%)", _format_money(tax_amount, currency)])
    totals_rows.append(["Total", _format_money(total, currency)])
    totals_rows.append(["Amount Paid", _format_money(amount_paid, currency)])
    totals_rows.append(["Balance Due", _format_money(balance_due, currency)])

    totals_table = Table(totals_rows, colWidths=[40 * mm, 36 * mm], hAlign="RIGHT")
    totals_table.setStyle(
        TableStyle(
            [
                ("ALIGN", (0, 0), (0, -1), "LEFT"),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("FONTSIZE", (0, 0), (-1, -1), 9.5),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LINEABOVE", (0, -3), (-1, -3), 1, indigo),
                ("FONTNAME", (0, -3), (-1, -3), "Helvetica-Bold"),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("BACKGROUND", (0, -1), (-1, -1), surface),
            ]
        )
    )
    story.append(totals_table)

    if invoice.get("notes"):
        story.append(Spacer(1, 8 * mm))
        story.append(Paragraph(f"<b>Notes:</b> {invoice['notes']}", muted_style))

    story.append(Spacer(1, 14 * mm))
    story.append(
        Paragraph(
            f"Thank you for partnering with {company_name}. This is a computer-generated invoice.",
            ParagraphStyle("Footer", parent=muted_style, alignment=1),
        )
    )

    doc.build(story)
    return buffer.getvalue()


async def create_invoice_from_payment(
    db: Any,
    payment: dict[str, Any],
    *,
    customer: dict[str, Any] | None = None,
    project: dict[str, Any] | None = None,
    quotation: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Generate a paid invoice/receipt record automatically after a verified payment."""
    existing = await db.invoices.find_one({"payment_ids": str(payment["_id"])})
    if existing:
        return existing

    business_doc = await db.site_content.find_one({"key": "business_settings"})
    business = (business_doc or {}).get("data", {})
    prefix = str(business.get("invoice_prefix", "INV"))
    inv_number = await next_sequence(db, prefix)

    amount = round(float(payment.get("amount", 0)), 2)
    tax_rate = float(quotation.get("tax_rate_percent", business.get("tax_rate_percent", 0))) if quotation else 0.0
    if tax_rate > 0:
        subtotal = round(amount / (1.0 + tax_rate / 100.0), 2)
        tax_amount = round(amount - subtotal, 2)
    else:
        subtotal = amount
        tax_amount = 0.0

    label = payment.get("description") or f"Payment ({payment.get('payment_type', 'project')})"
    now = utc_now()
    doc = {
        "invoice_number": inv_number,
        "customer_id": payment["customer_id"],
        "customer_name": (customer or {}).get("full_name", payment.get("customer_name", "")),
        "customer_email": (customer or {}).get("email", payment.get("customer_email", "")),
        "customer_company": (customer or {}).get("company_name", ""),
        "project_id": payment.get("project_id"),
        "project_code": (project or {}).get("project_code"),
        "quotation_id": payment.get("quotation_id"),
        "payment_ids": [str(payment["_id"])],
        "payment_reference": payment.get("cf_payment_id") or payment.get("cf_order_id_local"),
        "currency": payment.get("currency", "INR"),
        "items": [
            {
                "description": label,
                "quantity": 1,
                "unit_price": subtotal,
                "amount": subtotal,
            }
        ],
        "subtotal": subtotal,
        "discount_amount": 0.0,
        "tax_rate_percent": tax_rate,
        "tax_amount": tax_amount,
        "total_amount": amount,
        "amount_paid": amount,
        "refunded_amount": 0.0,
        "status": "paid",
        "issue_date": now,
        "due_date": now,
        "notes": "Automatically generated upon verified Cashfree payment.",
        "created_at": now,
        "updated_at": now,
    }
    res = await db.invoices.insert_one(doc)
    doc["_id"] = res.inserted_id
    return doc
