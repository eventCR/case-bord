/*
 * 接続の設定。SETUP.md の手順で作った URL を入れます。
 *   apiUrl … Apps Script を「ウェブアプリ」としてデプロイしたときの URL（…/exec で終わる）
 * 公開されても問題ない値です（パスワードなど、秘密の値は入れません）。
 * 空のままだと、架空のサンプルを読み取り専用で表示します。
 */
window.BOARD_CONFIG = {
  apiUrl: "https://script.google.com/macros/s/AKfycbwguLMGRTZOyuPJELE-Xsbp49x3ccCuOHXFuNVFz5SWPjY23kogENmr6rOGTaxyR6bhVQ/exec",
  pollSeconds: 30
};
