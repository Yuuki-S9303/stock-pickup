const DEFAULT_URL = "https://graph.sbisec.co.jp/sbiscrapi/data/download_csv?token=2B19CCCBFC394B9D9FC1FBFFB8CFF2ABE2618889CB683C903C1B32EA1E080981D386F16E60ED1E79DF01D02C57E42639E44DA4590FF641CA3207C240&cs=m:0124567,c:012,i:,n:,b:,s:FISMNGCONFODTXTPAPCHEPHAOILRUBGLSSTLNFRMETMACELCTEQPRCMISELGRRLSHPAIRWHSCOMWHORETBNKSECINSFINREASVCOTHONN1,a:1|0|0,r1:0|10|1,r2:0|10|1,r3:0|10|1,r4:0|10|1,r5:0|10|1,r6:0|10|1,v0:TRDPRC_1|0|9.00|373000.00|1,v1:prcpct|20d|-60.46|118.61|1,v2:b_mktcap|0|541.00|49390934.00|1,v3:t_turnover|0|2.00|477153880.00|1,v4:t_avg_turnover|5|12.00|705602720.00|1,v5:t_yrhigh_date|--t_yrhigh_date|-9999999999|9999999999|1,v6:t_up_rate_52wlow|0|0.00|1897.15|1,v7:t_down_rate_52whigh|0|-90.89|0.00|1,v8:t_vol_ratio|0|0.00|4.08|1,v9:t_turnover_chg_rate|--t_turnover_chg_rate|0.00|445.35|1&sortid=c&issortasc=true";

const urlInput  = document.getElementById("screenerUrl");
const btnSave   = document.getElementById("btnSave");
const btnRun    = document.getElementById("btnRun");
const statusEl  = document.getElementById("status");
const warnBanner = document.getElementById("warnBanner");

function showStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.className = isError ? "error" : "";
  setTimeout(() => { statusEl.textContent = ""; }, 3000);
}

// 起動時：保存済みURLを読み込み＋失敗フラグ確認
chrome.storage.local.get(["screenerCsvUrl", "screenerFetchFailed"], (data) => {
  urlInput.value = data.screenerCsvUrl || DEFAULT_URL;
  if (data.screenerFetchFailed) {
    warnBanner.classList.add("show");
    // バナーを見たのでフラグをリセット
    chrome.storage.local.set({ screenerFetchFailed: false });
  }
});

// URL保存
btnSave.addEventListener("click", () => {
  const url = urlInput.value.trim();
  if (!url.startsWith("https://")) {
    showStatus("URLが正しくありません", true);
    return;
  }
  chrome.storage.local.set({ screenerCsvUrl: url }, () => {
    showStatus("✅ URLを保存しました");
    warnBanner.classList.remove("show");
  });
});

// ピックアップ実行（background.jsにメッセージ送信）
btnRun.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "RUN_PICKUP" });
  window.close();
});
