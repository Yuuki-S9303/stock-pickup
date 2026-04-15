// ==============================
// 設定値
// ==============================

// ① SBI スクリーナー CSV URL（デフォルト値。実際はstorage読み込み）
const SCREENER_CSV_URL_DEFAULT =
  "https://graph.sbisec.co.jp/sbiscrapi/data/download_csv?token=2B19CCCBFC394B9D9FC1FBFFB8CFF2ABE2618889CB683C903C1B32EA1E080981D386F16E60ED1E79DF01D02C57E42639E44DA4590FF641CA3207C240&cs=m:0124567,c:012,i:,n:,b:,s:FISMNGCONFODTXTPAPCHEPHAOILRUBGLSSTLNFRMETMACELCTEQPRCMISELGRRLSHPAIRWHSCOMWHORETBNKSECINSFINREASVCOTHONN1,a:1|0|0,r1:0|10|1,r2:0|10|1,r3:0|10|1,r4:0|10|1,r5:0|10|1,r6:0|10|1,v0:TRDPRC_1|0|9.00|373000.00|1,v1:prcpct|20d|-60.46|118.61|1,v2:b_mktcap|0|541.00|49390934.00|1,v3:t_turnover|0|2.00|477153880.00|1,v4:t_avg_turnover|5|12.00|705602720.00|1,v5:t_yrhigh_date|--t_yrhigh_date|-9999999999|9999999999|1,v6:t_up_rate_52wlow|0|0.00|1897.15|1,v7:t_down_rate_52whigh|0|-90.89|0.00|1,v8:t_vol_ratio|0|0.00|4.08|1,v9:t_turnover_chg_rate|--t_turnover_chg_rate|0.00|445.35|1&sortid=c&issortasc=true";

// storageからURLを取得（なければデフォルト値）
async function getScreenerCsvUrl() {
  return new Promise((resolve) => {
    chrome.storage.local.get("screenerCsvUrl", (data) => {
      resolve(data.screenerCsvUrl || SCREENER_CSV_URL_DEFAULT);
    });
  });
}

// ② SymbolStats のスプシ CSV URL
const SYMBOL_STATS_CSV_URL =
  "https://docs.google.com/spreadsheets/d/1EBlWYTlCCQqlWfyNWXsb2VcNxKH6YCxyLL4OXg4_NAA/export?format=csv&gid=56335468";

// ③ BanList CSV URL
const BANLIST_CSV_URL =
  "https://docs.google.com/spreadsheets/d/1EBlWYTlCCQqlWfyNWXsb2VcNxKH6YCxyLL4OXg4_NAA/export?format=csv&gid=1264424344";

// ④ RiskState CSV URL
const RISKSTATE_CSV_URL =
  "https://docs.google.com/spreadsheets/d/1EBlWYTlCCQqlWfyNWXsb2VcNxKH6YCxyLL4OXg4_NAA/export?format=csv&gid=1653461211";

// ⑤ Claude プロジェクトの URL
const CLAUDE_PROJECT_URL =
  "https://claude.ai/project/019cc6c4-4843-7205-a797-0d557e620368";

// ==============================
// 起動ログ
// ==============================
console.log("[pickup] service worker loaded");

// ==============================
// ユーティリティ
// ==============================

// Claudeタブを探す or 新規で開く
async function openOrActivateClaudeTab() {
  console.log("[pickup] openOrActivateClaudeTab");

  const tabs = await chrome.tabs.query({});
  let claudeTab = tabs.find((t) => t.url && t.url.startsWith(CLAUDE_PROJECT_URL));

  if (claudeTab) {
    console.log("[pickup] found existing Claude tab:", claudeTab.id, claudeTab.url);
    await chrome.tabs.update(claudeTab.id, { active: true });
    return claudeTab;
  }

  // なければ新規タブ
  const created = await chrome.tabs.create({ url: CLAUDE_PROJECT_URL, active: true });
  console.log("[pickup] created Claude tab:", created.id, created.url);
  return created;
}

// タブの読み込み完了待ち
async function waitForTabComplete(tabId) {
  console.log("[pickup] waitForTabComplete:", tabId);

  const tab = await chrome.tabs.get(tabId);
  if (tab.status === "complete") {
    console.log("[pickup] tab already complete");
    return;
  }

  await new Promise((resolve) => {
    const listener = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === "complete") {
        console.log("[pickup] tab completed:", tabId);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// CSV取得：まず直接fetch（tokenパラメータで認証）、失敗したらSBIタブ経由
async function fetchScreenerCsv(claudeTabId, url) {
  // ① まず直接fetchを試みる（URLにtoken埋め込み済みのため Cookie 不要の可能性あり）
  console.log("[pickup] fetchScreenerCsv: trying direct fetch first");
  try {
    const res = await fetch(url, { method: "GET", credentials: "omit" });
    console.log("[pickup] direct fetch status:", res.status);
    if (res.ok) {
      const text = await res.text();
      // HTMLが返ってきたら認証失敗とみなす
      if (!text.trim().startsWith("<")) {
        console.log("[pickup] direct fetch OK, len:", text.length);
        return text;
      }
      console.warn("[pickup] direct fetch returned HTML, falling back to SBI tab");
      chrome.storage.local.set({ screenerFetchFailed: true });
    }
  } catch (e) {
    console.warn("[pickup] direct fetch failed:", e.message);
  }

  // ② 直接fetchが失敗したらSBIタブ経由（Cookie送信）
  console.log("[pickup] trying SBI tab fetch");
  const tabs = await chrome.tabs.query({});
  const sbiTab = tabs.find((t) => t.url && t.url.includes("sbisec.co.jp"));

  if (!sbiTab) {
    console.warn("[pickup] SBI tab not found");
    chrome.storage.local.set({ screenerFetchFailed: true });
    await chrome.scripting.executeScript({
      target: { tabId: claudeTabId },
      func: () => alert("スクリーナーCSVの取得に失敗しました。\n拡張機能のアイコンをクリックしてURLを更新してください。"),
    });
    return "";
  }

  const [result] = await chrome.scripting.executeScript({
    target: { tabId: sbiTab.id },
    func: async (csvUrl) => {
      try {
        const res = await fetch(csvUrl, { method: "GET", credentials: "include" });
        if (!res.ok) return { ok: false, text: "" };
        const text = await res.text();
        return { ok: true, text };
      } catch (e) {
        return { ok: false, text: "", error: String(e) };
      }
    },
    args: [url],
  });

  const data = result?.result;
  console.log("[pickup] SBI tab fetch: ok=", data?.ok, "len=", data?.text?.length);
  return data?.ok ? data.text : "";
}

// Google スプシ CSV（認証不要）は background から直接取得
async function fetchCsvText(url) {
  console.log("[pickup] fetchCsvText start:", url);
  try {
    const res = await fetch(url, { method: "GET", credentials: "omit" });
    console.log("[pickup] fetchCsvText status:", res.status);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    console.log("[pickup] fetchCsvText len:", text.length);
    return text;
  } catch (e) {
    console.error("[pickup] fetchCsvText error:", e);
    return "";
  }
}

// 予算を聞く（アクティブタブで prompt）
async function askBudget(tabId) {
  console.log("[pickup] askBudget via executeScript");

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const raw = window.prompt("予算（円）を数字だけで入力してください（例：300000）", "");
      return raw;
    },
  });

  console.log("[pickup] budgetRaw:", result);
  return result;
}

// ==============================
// Claude への投稿本体（Claudeタブ内で実行）
// ==============================
function postToClaude(budget, screenerCsv, symbolStatsCsv, banListCsv, riskStateCsv) {
  console.log("[pickup/content] start postToClaude. location:", location.href);

  const status = {
    editorFound: false,
    sendButtonFound: false,
    sentBy: null,
    messageLength: 0,
    error: null,
  };

  // 1. 入力欄の取得
  const editor =
    document.querySelector("div.tiptap.ProseMirror") ||
    document.querySelector('div[contenteditable="true"]');

  status.editorFound = !!editor;
  if (!editor) {
    console.error("[pickup/content] editor not found");
    alert("入力欄が見つかりませんでした。");
    status.error = "editor_not_found";
    return status;
  }

  // 2. メッセージ組み立て
  const message = [
    "銘柄ピックアップよろしく！",
    "",
    "【モード】通常モード",
    `【予算】${Number(budget).toLocaleString()}円`,
    "",
    "▼スクリーナー結果CSV",
    "```csv",
    screenerCsv.trim(),
    "```",
    "",
    "▼SymbolStats CSV",
    "```csv",
    symbolStatsCsv.trim(),
    "```",
    "",
    "▼RiskGuard（BanList / RiskState）",
    "▼BanList CSV",
    "```csv",
    banListCsv.trim(),
    "```",
    "",
    "▼RiskState CSV",
    "```csv",
    riskStateCsv.trim(),
    "```",
  ].join("\n");

  status.messageLength = message.length;

  // 3. 入力欄にセット（execCommand insertText が Tiptap で動作する）
  try {
    editor.focus();
    document.execCommand("selectAll", false, null);
    document.execCommand("delete", false, null);
    const ok = document.execCommand("insertText", false, message);
    console.log("[pickup/content] insertText result:", ok);
    if (!ok) {
      editor.textContent = message;
    }
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  } catch (e) {
    console.error("[pickup/content] insert error:", e);
    status.error = "insert_error:" + String(e);
    return status;
  }

  // 4. 送信ボタンを探してクリック
  let sendButton =
    document.querySelector('button[aria-label="Send Message"]') ||
    document.querySelector('button[aria-label="Send"]') ||
    document.querySelector('button[aria-label="メッセージを送信"]') ||
    document.querySelector('button[data-testid="send-button"]') ||
    document.querySelector('button[type="submit"]');

  if (!sendButton) {
    sendButton = Array.from(document.querySelectorAll("button")).find(b => {
      const aria = (b.getAttribute("aria-label") || "").toLowerCase();
      const text = b.textContent.trim();
      return !b.disabled && (
        aria.includes("send") || aria.includes("送信") ||
        text === "Send" || text === "送信"
      );
    });
  }

  if (sendButton && !sendButton.disabled) {
    sendButton.click();
    status.sendButtonFound = true;
    status.sentBy = "button";
    console.log("[pickup/content] send button clicked");
  } else {
    // フォールバック：Enterキー
    console.warn("[pickup/content] send button not found, trying Enter");
    editor.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true,
    }));
    editor.dispatchEvent(new KeyboardEvent("keyup", {
      key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true,
    }));
    status.sentBy = "enter";
  }

  return status;
}

// ==============================
// メインフロー（アイコンクリック）
// ==============================
async function runManualFlow() {
  console.log("[pickup] runManualFlow start");

  try {
    // 1. Claudeタブをアクティブにする（なければ作成）
    const claudeTab = await openOrActivateClaudeTab();
    const tabId = claudeTab.id;

    // 2. 読み込み完了を待つ
    await waitForTabComplete(tabId);

    // 3. 予算を聞く
    const budgetRaw = await askBudget(tabId);
    if (!budgetRaw) {
      console.log("[pickup] budget canceled by user");
      return;
    }

    const clean = String(budgetRaw).replace(/[^0-9]/g, "");
    const budgetNum = Number(clean);
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      console.warn("[pickup] invalid budget:", budgetRaw);
      return;
    }
    console.log("[pickup] budgetNum:", budgetNum);

    // 4. CSV を取得（スクリーナーは直接fetch優先、失敗したらSBIタブ経由）
    const screenerCsvUrl = await getScreenerCsvUrl();
    const [screenerCsv, symbolStatsCsv, banListCsv, riskStateCsv] = await Promise.all([
      fetchScreenerCsv(tabId, screenerCsvUrl),
      fetchCsvText(SYMBOL_STATS_CSV_URL),
      fetchCsvText(BANLIST_CSV_URL),
      fetchCsvText(RISKSTATE_CSV_URL),
    ]);

    console.log("[pickup] CSVs fetched. posting to Claude...");

    // 5. Claudeタブを確実にフォーカスしてから投稿
    //    execCommand("insertText") はタブがフォーカスされていないと動かないため
    await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update((await chrome.tabs.get(tabId)).windowId, { focused: true });
    await new Promise(r => setTimeout(r, 300)); // フォーカス反映待ち

    const [injectResult] = await chrome.scripting.executeScript({
      target: { tabId },
      func: postToClaude,
      args: [budgetNum, screenerCsv, symbolStatsCsv, banListCsv, riskStateCsv],
    });

    console.log("[pickup] postToClaude result:", injectResult && injectResult.result);
    console.log("[pickup] runManualFlow done");
  } catch (e) {
    console.error("[pickup] runManualFlow error:", e);
  }
}

// ==============================
// popup.js からのメッセージ受信
// ==============================
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "RUN_PICKUP") {
    console.log("[pickup] RUN_PICKUP message received");
    runManualFlow();
  }
});
