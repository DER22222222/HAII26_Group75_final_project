import { useEffect, useRef, type ReactNode } from "react";

/** Side panel with the user guide. Non-modal: the page stays usable beside it. */
export function HelpPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!open) return;
    heading.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <aside
      id="help-panel"
      aria-labelledby="help-title"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[400px] flex-col border-l border-slate-200 bg-white shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h2 id="help-title" ref={heading} tabIndex={-1} className="text-base font-semibold text-slate-900 outline-none">
          使用說明
        </h2>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label="關閉使用說明">
          ✕
        </button>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 text-sm leading-relaxed text-slate-700">
        <p>
          Decisio 幫你把一個兩難的選擇拆成「準則 × 方案」來比較。<strong>AI 只提供草稿與說明，分數、權重和最後的決定都由你確認。</strong>
        </p>

        <Section title="1. 開始一個決策">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>試用示範</b>：首頁按「試用示範：研究所選校」，可以直接看完整流程。
            </li>
            <li>
              <b>用一句話描述</b>：按「開始新的決策」，寫下你的兩難，按「請 AI 產生草稿」。AI 會列出準則和方案；有不清楚的地方會先問你。
            </li>
            <li>勾選要保留的項目、修改文字，再按「確認建立」。也可以按「跳過 AI，手動建立」。</li>
          </ul>
        </Section>

        <Section title="2. 在比較矩陣評分">
          <ul className="list-disc space-y-1 pl-5">
            <li>每格填 0–10 分，<b>10 永遠代表對你最好</b>。成本型準則（例如生活成本）越便宜分數越高。準則名稱下方會寫出 10 分和 0 分各代表什麼。</li>
            <li>顯示「缺」的格子不會被當成 0 分，只是還沒有確認的值。</li>
            <li>每格旁的按鈕可以寫下評分理由與來源。</li>
            <li>「編輯準則」可以改名稱、說明、類型，或停用某個準則；「＋ 方案」可以新增方案。</li>
            <li>「請 AI 建議其他準則」會列出可能漏掉的考量，按「採用」才會加入。</li>
          </ul>
        </Section>

        <Section title="3. 調整權重、看排名">
          <ul className="list-disc space-y-1 pl-5">
            <li>拖動滑桿或輸入 0–100 設定每個準則有多重要，系統會自動換算成總和 100%。</li>
            <li>排名會立即重算；點開排名下方的「計算方式」可以看到公式與規則。</li>
            <li>
              <b>只用已確認評分</b>（預設）：評分不完整的方案不排名。<b>暫定計算</b>：先忽略缺漏的格子，用其餘權重排名，結果標為「⚠ 暫定」。
            </li>
            <li>「將目前設為基準」可以記住一組權重，之後用「重設為基準」回到這組設定。</li>
          </ul>
        </Section>

        <Section title="4. 敏感度分析">
          <p>回答「什麼條件會讓第一名改變」：例如某個準則的權重超過多少%，第一名就會換人。如果小小的調整就會改變結果，代表這個決定很接近，值得再想想。</p>
        </Section>

        <Section title="5. 研究中心：查公開資訊">
          <ul className="list-disc space-y-1 pl-5">
            <li>切到「研究中心」分頁，選一個方案和要查的準則（最多 6 個），按「研究」。在比較矩陣填上官方網址，可以優先找官方來源。</li>
            <li>每筆證據都附上原始來源連結，請點開自行查證。</li>
            <li>
              結果狀態：<b>找到證據</b>、<b>資訊不足</b>（有資料但不夠下結論）、<b>查無資料</b>（搜尋成功但沒找到，不代表不存在）、<b>來源衝突</b>（說法不一致）、<b>研究失敗</b>（服務出錯，可以重試）。
            </li>
            <li>證據充足時，AI 會給「評分草稿」。草稿不會進入排名，要你按「接受」或「修改分數」後才會寫入比較矩陣，並標示「AI · 已確認」或「AI · 你已修改」。</li>
            <li>不同意可以按「拒絕」「需要釐清」或「標為未知」，原本的評分都不會被改動。</li>
            <li>自己找到的資料可以用「＋ 手動新增證據」加入。</li>
            <li>每小時最多 10 次研究；相同的研究 24 小時內會直接用快取。達到上限時會顯示倒數，時間到再重試即可。</li>
          </ul>
        </Section>

        <Section title="6. AI 解讀與 AI 助理">
          <ul className="list-disc space-y-1 pl-5">
            <li>「請 AI 解讀目前結果」：AI 只根據計算結果說明第一名的理由、取捨、什麼情況下排名會改變，並提出反思問題。它不會替你下結論。</li>
            <li>「AI 助理」可以用對話方式問問題，例如「為什麼 A 比 B 高？」。</li>
          </ul>
        </Section>

        <Section title="7. 資料存在哪裡">
          <ul className="list-disc space-y-1 pl-5">
            <li>專案只存在這台裝置的瀏覽器裡，伺服器不會保存。換電腦、換瀏覽器或清除瀏覽資料後就看不到了。</li>
            <li>「匯出 JSON」可以備份，包含來源、證據與審核紀錄；首頁的「匯入 JSON」可以還原。</li>
            <li>研究時，搜尋服務只會收到「方案名稱＋準則名稱」；詳細說明見研究中心的「隱私說明」。請不要輸入身分證號、聯絡方式等敏感資料。</li>
          </ul>
        </Section>

        <Section title="常見問題">
          <dl className="space-y-2">
            <div>
              <dt className="font-medium text-slate-900">右上角顯示「正在檢查 AI 服務」或「AI 暫時無法連線」？</dt>
              <dd>免費主機閒置後會休眠，第一次使用要等幾十秒喚醒，之後重新整理即可。這段時間評分、權重和排名都能照常使用。</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-900">為什麼某個方案「未排名」？</dt>
              <dd>它還有沒確認的評分。補上分數、停用該準則，或改用「暫定計算」。</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-900">AI 的分數可以直接相信嗎？</dt>
              <dd>不行。AI 可能理解錯誤或引用過時資料，所以所有 AI 產出都要你審核。請看證據和來源，再決定要不要接受。</dd>
            </div>
          </dl>
        </Section>

        <p className="text-xs text-slate-500">本工具不提供財務、法律或醫療等專業建議。按 Esc 可以關閉這個面板。</p>
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}
