import { formatDate } from "./format";
import type { CategoryId, Expense, Group, Locale, PersonalTxn, Profile, Settlement } from "./types";
import { CATEGORIES } from "./types";

const csvEscape = (value: string | number | null | undefined): string => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCSV = (rows: (string | number | null)[][]): string =>
  rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");

export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob(["\uFEFF", content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const categoryName = (id: CategoryId): string =>
  CATEGORIES.find((c) => c.id === id)?.en ?? "Other";

const stamp = () => new Date().toISOString().slice(0, 10);

/* ------------------------------------ CSV ----------------------------------- */

export function exportGroupCSV({
  group,
  expenses,
  settlements,
  memberName,
}: {
  group: Group;
  expenses: Expense[];
  settlements: Settlement[];
  memberName: (id: string) => string;
}): void {
  const rows: (string | number | null)[][] = [
    ["MIZAN shared statement"],
    ["Space", group.name],
    ["Currency", group.currency],
    ["Generated", new Date().toISOString()],
    [],
    [
      "Date",
      "Title",
      "Category",
      "Paid by",
      "Total",
      "Currency",
      "Participants",
      "Shares",
      "Rounding delta",
      "Receipt",
      "Edited",
      "Description",
    ],
  ];

  for (const expense of [...expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([
      new Date(expense.date).toISOString().slice(0, 10),
      expense.title,
      categoryName(expense.category),
      memberName(expense.paidBy),
      expense.amount.toFixed(2),
      expense.currency,
      expense.participants.map(memberName).join(" | "),
      expense.shares.map((share) => `${memberName(share.userId)}:${share.amount.toFixed(2)}`).join(" | "),
      expense.roundingDelta.toFixed(2),
      expense.receiptName ?? "",
      expense.editedAt ? `yes (${expense.editCount})` : "",
      expense.description,
    ]);
  }

  rows.push([], ["Settlements"], ["Date", "From", "To", "Amount", "Currency", "Status", "Note"]);
  for (const settlement of settlements) {
    rows.push([
      new Date(settlement.createdAt).toISOString().slice(0, 10),
      memberName(settlement.from),
      memberName(settlement.to),
      settlement.amount.toFixed(2),
      settlement.currency,
      settlement.status,
      settlement.note,
    ]);
  }

  downloadFile(`mizan-${slug(group.name)}-${stamp()}.csv`, toCSV(rows), "text/csv");
}

export function exportPersonalCSV({
  profile,
  transactions,
}: {
  profile: Profile;
  transactions: PersonalTxn[];
}): void {
  const rows: (string | number | null)[][] = [
    ["MIZAN personal statement"],
    ["Owner", profile.name],
    ["Base currency", profile.baseCurrency],
    ["Generated", new Date().toISOString()],
    [],
    ["Date", "Type", "Category", "Note", "Currency", "Amount", "Source", "Space"],
  ];

  for (const txn of [...transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([
      new Date(txn.date).toISOString().slice(0, 10),
      txn.type,
      categoryName(txn.category),
      txn.note,
      txn.currency,
      txn.amount.toFixed(2),
      txn.source,
      txn.groupName ?? "",
    ]);
  }

  // Wallets are per currency: report each native balance separately.
  const balances: Record<string, number> = {};
  for (const txn of transactions) {
    const sign = txn.type === "income" ? 1 : -1;
    balances[txn.currency] = (balances[txn.currency] ?? 0) + txn.amount * sign;
  }
  rows.push([], ["Balances by currency"], ["Currency", "Balance"]);
  for (const [code, amount] of Object.entries(balances)) {
    rows.push([code, amount.toFixed(2)]);
  }

  downloadFile(`mizan-personal-${stamp()}.csv`, toCSV(rows), "text/csv");
}

const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "space";

/* ------------------------------------ PDF ----------------------------------- */

interface PdfRow {
  cells: string[];
  bold?: boolean;
  tone?: "ink" | "muted";
}

async function buildPdf({
  title,
  subtitle,
  meta,
  columns,
  widths,
  rows,
  footerNote,
  filename,
}: {
  title: string;
  subtitle: string;
  meta: string[];
  columns: string[];
  widths: number[];
  rows: PdfRow[];
  footerNote: string;
  filename: string;
}): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(6, 9, 14);
  doc.rect(0, 0, pageWidth, 92, "F");
  doc.setTextColor(47, 227, 168);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("MIZAN", margin, 38);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text(title, margin, 62);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(160, 172, 188);
  doc.text(subtitle, margin, 78);
  doc.text(`Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")}`, pageWidth - margin, 78, {
    align: "right",
  });

  let y = 118;
  doc.setTextColor(90, 100, 115);
  doc.setFontSize(8.5);
  for (const line of meta) {
    doc.text(line, margin, y);
    y += 12;
  }
  y += 8;

  // header row
  doc.setFillColor(240, 243, 246);
  doc.rect(margin, y - 10, contentWidth, 20, "F");
  doc.setTextColor(35, 45, 60);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  let x = margin + 6;
  columns.forEach((column, index) => {
    doc.text(column, x, y + 3);
    x += widths[index];
  });
  y += 22;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);

  for (const row of rows) {
    if (y > pageHeight - 60) {
      doc.addPage();
      y = 60;
    }
    if (row.bold) {
      doc.setFont("helvetica", "bold");
      doc.setTextColor(20, 30, 45);
    } else {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(row.tone === "muted" ? 130 : 45, row.tone === "muted" ? 140 : 55, 70);
    }
    let cellX = margin + 6;
    row.cells.forEach((cell, index) => {
      const maxWidth = widths[index] - 8;
      const lines = doc.splitTextToSize(cell ?? "", maxWidth) as string[];
      doc.text(lines.slice(0, 2), cellX, y);
      cellX += widths[index];
    });
    y += 16 + (row.cells.some((cell) => cell.length > 40) ? 10 : 0);
    doc.setDrawColor(226, 231, 237);
    doc.line(margin, y - 8, pageWidth - margin, y - 8);
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(140, 150, 160);
    doc.text(footerNote, margin, pageHeight - 28);
    doc.text(`Page ${page} of ${pages}`, pageWidth - margin, pageHeight - 28, { align: "right" });
  }

  doc.save(filename);
}

export async function exportGroupPDF({
  group,
  expenses,
  settlements,
  memberName,
  balances,
}: {
  group: Group;
  expenses: Expense[];
  settlements: Settlement[];
  memberName: (id: string) => string;
  balances: Record<string, number>;
}): Promise<void> {
  const rows: PdfRow[] = [...expenses]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((expense) => ({
      cells: [
        new Date(expense.date).toISOString().slice(0, 10),
        `${expense.title}${expense.editedAt ? " (edited)" : ""}`,
        memberName(expense.paidBy),
        `${expense.currency} ${expense.amount.toFixed(2)}`,
        `${expense.currency} ${(expense.shares.find((s) => s.userId === expense.paidBy)?.amount ?? 0).toFixed(2)}`,
        `+${expense.roundingDelta.toFixed(2)}`,
        expense.receiptName ? "yes" : "—",
      ],
      tone: "ink" as const,
    }));

  rows.push({
    cells: ["", "TOTAL", "", `${group.currency} ${expenses.reduce((a, e) => a + e.amount, 0).toFixed(2)}`, "", "", ""],
    bold: true,
  });

  rows.push({ cells: [], bold: true });
  rows.push({ cells: ["MEMBER", "POSITION", "", "", "", "", ""], bold: true });
  for (const member of group.members) {
    const net = balances[member.userId] ?? 0;
    rows.push({
      cells: [
        member.name,
        net > 0.005 ? `is owed ${group.currency} ${net.toFixed(2)}` : net < -0.005 ? `owes ${group.currency} ${Math.abs(net).toFixed(2)}` : "settled",
        "",
        "",
        "",
        "",
        "",
      ],
      tone: "muted",
    });
  }

  if (settlements.length > 0) {
    rows.push({ cells: [], bold: true });
    rows.push({ cells: ["SETTLEMENT DATE", "FROM → TO", "AMOUNT", "STATUS", "", "", ""], bold: true });
    for (const settlement of settlements) {
      rows.push({
        cells: [
          new Date(settlement.createdAt).toISOString().slice(0, 10),
          `${memberName(settlement.from)} → ${memberName(settlement.to)}`,
          `${settlement.currency} ${settlement.amount.toFixed(2)}`,
          settlement.status,
          "",
          "",
          "",
        ],
        tone: "muted",
      });
    }
  }

  await buildPdf({
    title: `Shared statement · ${group.name}`,
    subtitle: `Fixed base currency ${group.currency} · receipt policy ${group.receiptPolicy}`,
    meta: [
      `Members: ${group.members.map((m) => `${m.name} (${m.status})`).join(", ")}`,
      `Expenses: ${expenses.length} · Settlements: ${settlements.length} · Rounding deltas preserved for audit`,
      `Ledger check: ${Object.values(balances).reduce((a, b) => a + b, 0).toFixed(2)} ${group.currency}`,
    ],
    columns: ["Date", "Expense", "Paid by", "Total", "Payer share", "Round", "Receipt"],
    widths: [58, 168, 92, 78, 78, 44, 42],
    rows,
    footerNote: "MIZAN · expenses are immutable — edits preserve prior versions in the audit trail.",
    filename: `mizan-${slug(group.name)}-${stamp()}.pdf`,
  });
}

export async function exportPersonalPDF({
  profile,
  transactions,
  locale,
  balances,
}: {
  profile: Profile;
  transactions: PersonalTxn[];
  locale: Locale;
  balances: Record<string, number>;
}): Promise<void> {
  const rows: PdfRow[] = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((txn) => ({
      cells: [
        formatDate(txn.date, "en"),
        txn.note,
        categoryName(txn.category),
        `${txn.type === "income" ? "+" : "-"}${txn.currency} ${txn.amount.toFixed(2)}`,
        txn.source === "group-sync" ? `group · ${txn.groupName ?? ""}` : txn.source,
      ],
    }));

  await buildPdf({
    title: "Personal statement",
    subtitle: `${profile.name} · @${profile.username}`,
    meta: [
      `Base currency: ${profile.baseCurrency} · transactions: ${transactions.length}`,
      ...Object.entries(balances).map(([code, amount]) => `${code} balance: ${amount.toFixed(2)}`),
      "Balances are reported per native currency — no exchange-rate conversion applied.",
    ],
    columns: ["Date", "Note", "Category", "Amount", "Source"],
    widths: [66, 190, 116, 78, 82],
    rows,
    footerNote: `MIZAN · private to ${profile.name}. Exported ${locale === "ar" ? "in English for compatibility" : "from the personal wallet"}.`,
    filename: `mizan-personal-${stamp()}.pdf`,
  });
}
