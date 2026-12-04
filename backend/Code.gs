/**
 * @OnlyCurrentDoc
 * (위 한 줄은 이 스크립트가 붙어 있는 시트 하나에만 접근하도록 권한을 좁힌다. 지우지 말 것.)
 *
 * 전병우 20대 종료 파티 · RSVP 수집기 (Google Apps Script)
 *
 * 초대 사이트가 보낸 참석 정보를 이 스크립트가 붙어 있는 구글 시트의 'RSVP' 탭에
 * 한 사람당 한 줄로 정리합니다. 같은 사람이 내용을 수정해 다시 보내면 새 줄이 아니라
 * 기존 줄이 갱신됩니다.
 *
 * 설치 (3분):
 *   1. sheets.new 로 새 구글 시트를 만든다.
 *   2. 확장 프로그램 > Apps Script 를 열고, 기본 코드를 지운 뒤 이 파일 전체를 붙여 넣고 저장한다.
 *   3. 배포 > 새 배포 > 유형: 웹 앱
 *        실행 계정: 나 / 액세스 권한: 모든 사용자  → 배포
 *      (처음 한 번 권한 승인 창이 뜬다. '고급' > '...(으)로 이동'으로 승인.)
 *   4. 나온 웹 앱 URL(.../exec)을 사이트의 config.js 에 붙여 넣는다.
 *
 * 코드를 고친 뒤에는 배포 > 배포 관리 > 수정(연필) > 버전: 새 버전 으로 다시 배포해야 반영됩니다.
 */

const SHEET_NAME = 'RSVP';
const HEADERS = ['제출 시각', '이름', '연락처', '같이 올 사람', '예상 도착', '수정 횟수', 'rid'];
const MAX_ROWS = 500; // 장난으로 무한정 쌓이는 것 방지

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const name = clean_(body.name, 40);
    const contact = clean_(body.contact, 30);
    if (!name || !contact) return json_({ ok: false, error: 'name_and_contact_required' });
    const plus = clean_(body.plus, 120);
    const eta = clean_(body.eta, 30) || '미정';
    const rid = String(body.rid || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

    const sheet = getSheet_();
    const now = new Date();
    const row = rid ? findRow_(sheet, rid) : 0;
    if (row) {
      const edits = Number(sheet.getRange(row, 6).getValue()) || 0;
      sheet.getRange(row, 1, 1, HEADERS.length).setValues([[now, name, contact, plus, eta, edits + 1, rid]]);
    } else {
      if (sheet.getLastRow() - 1 >= MAX_ROWS) return json_({ ok: false, error: 'full' });
      sheet.appendRow([now, name, contact, plus, eta, 0, rid]);
    }
    return json_({ ok: true, updated: !!row, count: Math.max(sheet.getLastRow() - 1, 0) });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/** 사이트에 "현재 N명 접수됨"을 보여 주기 위한 숫자만 돌려준다. 개인정보는 나가지 않는다. */
function doGet() {
  return json_({ ok: true, count: Math.max(getSheet_().getLastRow() - 1, 0) });
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME, 0);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
    sheet.getRange('B:E').setNumberFormat('@'); // 010… 의 맨 앞 0 이 사라지지 않도록 텍스트로 고정
    sheet.getRange('G:G').setNumberFormat('@');
    sheet.setColumnWidths(1, 5, 150);
    sheet.getRange('I1').setValue('응답 수').setFontWeight('bold');
    sheet.getRange('J1').setFormula('=COUNTA(B2:B)');
  }
  return sheet;
}

function findRow_(sheet, rid) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const hit = sheet.getRange(2, 7, last - 1, 1).createTextFinder(rid).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : 0;
}

/** 공백 정리, 길이 제한, 수식으로 해석될 수 있는 맨 앞 '=' 제거. */
function clean_(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().replace(/^=+/, '').slice(0, max);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
