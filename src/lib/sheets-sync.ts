import { sheets as createSheetsClient, auth as sheetsAuth, sheets_v4 } from "@googleapis/sheets";
import { normalizeStudentId, RosterStudent } from "./roster";

export function getSpreadsheetId(): string {
  return (
    process.env.GOOGLE_SPREADSHEET_ID?.trim() ||
    "14nmc2vj8S4wl8znXFhv3o3shpLlQo01T9srWY3L-dQg"
  );
}

export function isSheetsConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_EMAIL?.trim() &&
      process.env.GOOGLE_PRIVATE_KEY?.trim()
  );
}

function getSheetsClient(): sheets_v4.Sheets {
  if (!isSheetsConfigured()) {
    throw new Error(
      "Google Sheets Service Account credentials (GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY) are not configured."
    );
  }
  const auth = new sheetsAuth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL!.trim(),
    key: process.env.GOOGLE_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  return createSheetsClient({ version: "v4", auth });
}

function colLetter(idx0: number): string {
  let res = "";
  let n = idx0 + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    res = String.fromCharCode(65 + rem) + res;
    n = Math.floor((n - 1) / 26);
  }
  return res;
}

export interface SyncWeekResult {
  configured: boolean;
  syncedCount: number;
  syncedStudentIds: string[];
  unmatchedNames: string[];
}

/**
 * Reads 'Attendance Tracker'!A8:C260 live so row indices remain accurate even if
 * walk-in students were inserted earlier, then marks WEEK HELD? and all present
 * students for the given week in a single batchUpdate request.
 */
export async function syncWeekToGoogleSheet(
  weekNum: number,
  presentStudents: RosterStudent[]
): Promise<SyncWeekResult> {
  if (!isSheetsConfigured()) {
    return {
      configured: false,
      syncedCount: 0,
      syncedStudentIds: [],
      unmatchedNames: presentStudents.map((s) => s.fullName),
    };
  }

  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const wkCol = colLetter(6 + (weekNum - 1)); // G (idx 6) = W1 .. Q (idx 16) = W11

  const readRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "'Attendance Tracker'!A8:C260",
  });
  const rows = readRes.data.values || [];

  const rowByNormSid = new Map<string, number>();
  const rowByNameLower = new Map<string, number>();
  rows.forEach((r, idx) => {
    const r1 = 8 + idx;
    const grp = r[0];
    if (grp && /^\d+$/.test(String(grp).trim())) {
      const name = String(r[1] || "").trim().toLowerCase();
      const sidNorm = normalizeStudentId(String(r[2] || ""));
      if (sidNorm) rowByNormSid.set(sidNorm, r1);
      if (name) rowByNameLower.set(name, r1);
    }
  });

  const dataUpdates: sheets_v4.Schema$ValueRange[] = [
    { range: `'Attendance Tracker'!${wkCol}5`, values: [[true]] },
  ];
  const syncedStudentIds: string[] = [];
  const unmatchedNames: string[] = [];

  for (const s of presentStudents) {
    const targetRow =
      rowByNormSid.get(s.studentIdNorm) ||
      rowByNameLower.get(s.fullName.trim().toLowerCase());
    if (targetRow) {
      dataUpdates.push({
        range: `'Attendance Tracker'!${wkCol}${targetRow}`,
        values: [[true]],
      });
      syncedStudentIds.push(s.studentIdNorm);
    } else {
      unmatchedNames.push(s.fullName);
    }
  }

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: dataUpdates,
    },
  });

  return {
    configured: true,
    syncedCount: syncedStudentIds.length,
    syncedStudentIds,
    unmatchedNames,
  };
}

/**
 * Inserts a newly added walk-in student cleanly right above their group's Total row
 * on both 'Attendance Tracker' and 'Group X Submissions', preserving all formulas.
 */
export async function insertStudentIntoGoogleSheet(params: {
  fullName: string;
  studentId: string;
  groupNum: number;
  activeWeek?: number | null;
  markPresent?: boolean;
}): Promise<{ configured: boolean; attRow1?: number }> {
  if (!isSheetsConfigured()) {
    return { configured: false };
  }

  const { fullName, studentId, groupNum, activeWeek, markPresent } = params;
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets.properties(sheetId,title)",
  });
  const sheetByTitle = new Map<string, number>();
  for (const s of meta.data.sheets || []) {
    if (s.properties?.title && typeof s.properties.sheetId === "number") {
      sheetByTitle.set(s.properties.title, s.properties.sheetId);
    }
  }

  const attSheetId = sheetByTitle.get("Attendance Tracker");
  const subTitle = `Group ${groupNum} Submissions`;
  const subSheetId = sheetByTitle.get(subTitle);
  if (typeof attSheetId !== "number" || typeof subSheetId !== "number") {
    throw new Error("Could not locate Attendance Tracker or Group Submissions tabs.");
  }

  // 1. Find group start and G{groupNum} Total row in Attendance Tracker
  const attRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "'Attendance Tracker'!A8:B260",
  });
  const attRows = attRes.data.values || [];
  let attStartR1 = -1;
  let attSubR0 = -1;
  for (let i = 0; i < attRows.length; i++) {
    const colA = String(attRows[i][0] || "").trim();
    if (colA === String(groupNum) && attStartR1 === -1) {
      attStartR1 = 8 + i;
    }
    if (colA === `G${groupNum} Total`) {
      attSubR0 = 7 + i; // 0-indexed row of G{groupNum} Total
      break;
    }
  }
  if (attStartR1 === -1 || attSubR0 === -1) {
    throw new Error(`Could not locate Group ${groupNum} rows in Attendance Tracker.`);
  }

  // 2. Find TOTAL summary row in Group X Submissions
  const subRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `'${subTitle}'!A8:B100`,
  });
  const subRows = subRes.data.values || [];
  let subTotalR0 = -1;
  let memberCountBefore = 0;
  for (let i = 0; i < subRows.length; i++) {
    const colA = String(subRows[i][0] || "").trim();
    if (colA === "TOTAL") {
      subTotalR0 = 7 + i;
      break;
    }
    if (/^\d+$/.test(colA)) memberCountBefore++;
  }
  if (subTotalR0 === -1) {
    throw new Error(`Could not locate TOTAL row in ${subTitle}.`);
  }

  // Insert 1 row right above each group's summary row (inheriting row formatting, checkboxes, dropdowns)
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          insertDimension: {
            range: {
              sheetId: attSheetId,
              dimension: "ROWS",
              startIndex: attSubR0,
              endIndex: attSubR0 + 1,
            },
            inheritFromBefore: true,
          },
        },
        {
          insertDimension: {
            range: {
              sheetId: subSheetId,
              dimension: "ROWS",
              startIndex: subTotalR0,
              endIndex: subTotalR0 + 1,
            },
            inheritFromBefore: true,
          },
        },
      ],
    },
  });

  const newAttR1 = attSubR0 + 1;
  const newAttEndR1 = newAttR1;
  const newAttSubR1 = newAttR1 + 1;

  const weekChecks = Array.from({ length: 11 }, (_, idx) =>
    Boolean(markPresent && activeWeek === idx + 1)
  );

  const attStudentFormulas = [
    groupNum,
    fullName,
    "", // Written as RAW right after
    `=COUNTIF(G${newAttR1}:Q${newAttR1}, TRUE)`,
    `=SUMPRODUCT((G${newAttR1}:Q${newAttR1}=FALSE)*1, (($G$5:$Q$5=TRUE)+($G$4:$Q$4>0)>0)*1)`,
    `=IFERROR(D${newAttR1}/(D${newAttR1}+E${newAttR1}), 0)`,
    ...weekChecks,
  ];

  const attSubRow = [
    `G${groupNum} Total`,
    `="Group ${groupNum} Summary (" & COUNTIF(A${attStartR1}:A${newAttEndR1}, ${groupNum}) & ")"`,
    `=COUNTIFS(A${attStartR1}:A${newAttEndR1}, ${groupNum}, C${attStartR1}:C${newAttEndR1}, "<>") & " IDs"`,
    `=SUM(D${attStartR1}:D${newAttEndR1})`,
    `=SUM(E${attStartR1}:E${newAttEndR1})`,
    `=IFERROR(D${newAttSubR1}/(D${newAttSubR1}+E${newAttSubR1}), 0)`,
    ...Array.from({ length: 11 }, (_, w) => {
      const col = colLetter(6 + w);
      return `=COUNTIF(${col}${attStartR1}:${col}${newAttEndR1}, TRUE)`;
    }),
  ];

  const newSubR1 = subTotalR0 + 1;
  const newSubEndR1 = newSubR1;
  const newSubTotalR1 = newSubR1 + 1;
  const subRowData: (string | number)[] = [
    memberCountBefore + 1,
    fullName,
    `=COUNTIFS($E$7:$Z$7, "Status", E${newSubR1}:Z${newSubR1}, "Done")`,
    `=C${newSubR1}/11`,
  ];
  for (let w = 0; w < 11; w++) {
    subRowData.push("Not done", "");
  }

  const subKpiRow: (string | number)[] = [
    `=COUNTA(B8:B${newSubEndR1})`,
    "",
    `=SUM(C8:C${newSubEndR1})`,
    `=IFERROR(AVERAGE(D8:D${newSubEndR1}), 0)`,
  ];
  const subTotalRow: (string | number)[] = [
    "TOTAL",
    `Group ${groupNum} Summary (${memberCountBefore + 1} Students)`,
    `=SUM(C8:C${newSubEndR1})`,
    `=IFERROR(AVERAGE(D8:D${newSubEndR1}), 0)`,
  ];
  for (let w = 0; w < 11; w++) {
    const stCol = colLetter(4 + w * 2);
    subKpiRow.push(`=COUNTIF(${stCol}8:${stCol}${newSubEndR1}, "Done")`, "");
    subTotalRow.push(`=COUNTIF(${stCol}8:${stCol}${newSubEndR1}, "Done")`, "");
  }

  const userEnteredBatch: sheets_v4.Schema$ValueRange[] = [
    { range: `'Attendance Tracker'!A${newAttR1}:Q${newAttR1}`, values: [attStudentFormulas] },
    { range: `'Attendance Tracker'!A${newAttSubR1}:Q${newAttSubR1}`, values: [attSubRow] },
    { range: `'${subTitle}'!A${newSubR1}:Z${newSubR1}`, values: [subRowData] },
    { range: `'${subTitle}'!A4:Z4`, values: [subKpiRow] },
    { range: `'${subTitle}'!A${newSubTotalR1}:Z${newSubTotalR1}`, values: [subTotalRow] },
  ];
  if (markPresent && activeWeek && activeWeek >= 1 && activeWeek <= 11) {
    const wkCol = colLetter(6 + (activeWeek - 1));
    userEnteredBatch.push({
      range: `'Attendance Tracker'!${wkCol}5`,
      values: [[true]],
    });
  }

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: userEnteredBatch,
    },
  });

  // Write Student ID strictly as RAW text so numeric/date-like IDs never auto-parse
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `'Attendance Tracker'!C${newAttR1}`,
    valueInputOption: "RAW",
    requestBody: { values: [[studentId]] },
  });

  return { configured: true, attRow1: newAttR1 };
}
