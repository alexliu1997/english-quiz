// Google Apps Script 入口：把試算表轉成 api.js 需要的 db、Utilities 轉成 deps。
// 部署方式：試算表「擴充功能 → Apps Script」綁定此專案，檔案放 grading.js、
// compose.js、api.js、Code.gs（Apps Script 裡副檔名都改 .gs 內容不變），
// 再「部署 → 網頁應用程式」：執行身分選自己、存取權選任何人。
// 若腳本不是綁定在試算表上，在「專案設定 → 指令碼屬性」加 SPREADSHEET_ID。

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    // 寫入時鎖住，避免同時註冊/交卷互相覆蓋；讀取也一起鎖，班級規模夠用。
    lock.waitLock(10000);
    var req;
    try {
      req = JSON.parse(e.postData.contents);
    } catch (parseError) {
      return jsonResponse({ ok: false, error: '請求格式錯誤' });
    }
    var result = handle(req, makeDb(), makeDeps());
    SpreadsheetApp.flush();
    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? String(err.message) : '系統錯誤'
    });
  } finally {
    lock.releaseLock();
  }
}

// 部署後用瀏覽器開網址確認活著。
function doGet() {
  return jsonResponse({ ok: true, service: 'quiz-api' });
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSpreadsheet() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('找不到試算表：請綁定腳本或設定 SPREADSHEET_ID');
  return ss;
}

function makeDeps() {
  return {
    sha256: function (str) {
      var bytes = Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256, String(str), Utilities.Charset.UTF_8);
      return bytes.map(function (b) {
        var hex = (b < 0 ? b + 256 : b).toString(16);
        return hex.length === 1 ? '0' + hex : hex;
      }).join('');
    },
    uuid: function () { return Utilities.getUuid(); },
    now: function () { return Date.now(); }
  };
}

function makeDb() {
  var ss = getSpreadsheet();

  function sheet(name) {
    var sh = ss.getSheetByName(name);
    if (!sh) throw new Error('找不到分頁：' + name);
    return sh;
  }

  function headers(sh) {
    if (sh.getLastRow() < 1) throw new Error('分頁缺少欄名列：' + sh.getName());
    return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]
      .map(function (h) { return String(h); });
  }

  // 寫入前先驗欄位：試算表沒有的欄位直接丟錯（寫明分頁和欄名），
  // 不要默默丟掉資料。append / update 都先全驗過才寫，不會寫一半。
  function checkFields(name, head, obj) {
    Object.keys(obj).forEach(function (field) {
      if (head.indexOf(field) === -1) {
        throw new Error('分頁 ' + name + ' 沒有欄位：' + field);
      }
    });
  }

  function cellValue(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  }

  return {
    rows: function (name) {
      var sh = sheet(name);
      var values = sh.getDataRange().getValues();
      if (values.length < 2) return [];
      var head = values[0].map(function (h) { return String(h); });
      var out = [];
      for (var r = 1; r < values.length; r++) {
        var row = {};
        var empty = true;
        for (var c = 0; c < head.length; c++) {
          var v = values[r][c];
          if (v instanceof Date) v = v.getTime();
          if (v !== '' && v !== null && v !== undefined) empty = false;
          row[head[c]] = v;
        }
        if (!empty) out.push(row);
      }
      return out;
    },

    append: function (name, obj) {
      var sh = sheet(name);
      var head = headers(sh);
      checkFields(name, head, obj);
      sh.appendRow(head.map(function (h) { return cellValue(obj[h]); }));
    },

    update: function (name, keyField, keyValue, patch) {
      var sh = sheet(name);
      var head = headers(sh);
      var keyCol = head.indexOf(keyField);
      if (keyCol === -1) throw new Error('分頁 ' + name + ' 沒有欄位：' + keyField);
      checkFields(name, head, patch);
      var values = sh.getDataRange().getValues();
      for (var r = 1; r < values.length; r++) {
        if (String(values[r][keyCol]) === String(keyValue)) {
          Object.keys(patch).forEach(function (field) {
            var col = head.indexOf(field);
            sh.getRange(r + 1, col + 1).setValue(cellValue(patch[field]));
          });
          return true;
        }
      }
      return false;
    },

    // api.js 的可選擴充：unassign 用它真的刪列；沒有它時 api.js 會改寫墓碑列。
    removeWhere: function (name, match) {
      var sh = sheet(name);
      var head = headers(sh);
      var values = sh.getDataRange().getValues();
      var removed = 0;
      for (var r = values.length - 1; r >= 1; r--) {
        var hit = Object.keys(match).every(function (field) {
          var col = head.indexOf(field);
          return col !== -1 && String(values[r][col]) === String(match[field]);
        });
        if (hit) {
          sh.deleteRow(r + 1);
          removed++;
        }
      }
      return removed;
    }
  };
}

// ---------- 第一次設定 ----------
// 在 Apps Script 編輯器選 setupSheets 按「執行」：建立缺少的分頁和欄名列。
// 已存在的分頁只在右側補缺欄，重跑不會清掉原有資料。
function setupSheets() {
  var QUESTION_COLS = ['id', 'type', 'stem', 'image', 'options', 'items', 'answer',
    'explanation', 'difficulty', 'skill', 'passageId', 'points'];
  var tabs = {
    '帳號': ['account', 'name', 'salt', 'hash', 'role', 'token', 'tokenExp', 'createdAt'],
    '學校答案': ['id', 'paperId', 'account', 'answers', 'revision'],
    '指派': ['account', 'exam'],
    '文章': ['id', 'title', 'text', 'image'],
    '卷子': ['id', 'exam', 'title', 'questionIds', 'timeLimitMin', 'category', 'students', 'uploadedAt'],
    '作答紀錄': ['id', 'account', 'mode', 'exam', 'paperId', 'questionIds', 'answers',
      'score', 'maxScore', 'result', 'submittedAt', 'attemptId']
  };
  ['會考', '學測', 'SAT', '多益', '雅思'].forEach(function (e) { tabs[e] = QUESTION_COLS; });
  var ss = getSpreadsheet();
  var made = [];
  Object.keys(tabs).forEach(function (name) {
    var existing = ss.getSheetByName(name);
    if (existing) {
      var width = existing.getLastColumn();
      var cols = width ? existing.getRange(1, 1, 1, width).getValues()[0] : [];
      var missing = tabs[name].filter(function (col) { return cols.indexOf(col) < 0; });
      if (missing.length) {
        var extra = width + missing.length - existing.getMaxColumns();
        if (extra > 0) existing.insertColumnsAfter(existing.getMaxColumns(), extra);
        existing.getRange(1, width + 1, 1, missing.length).setValues([missing]);
        made.push(name + ' 補欄 ' + missing.join(', '));
      }
      return;
    }
    var sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, tabs[name].length).setValues([tabs[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@'); // 純文字，避免 JSON 或帳號被轉成數字、日期
    made.push(name);
  });
  Logger.log(made.length ? '已建立：' + made.join('、') : '分頁都已存在，沒有改動');
}
