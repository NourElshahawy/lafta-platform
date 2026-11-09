import Link from "next/link";

export function MarketHeader() {
  return (
    <header className="market-head">
      <Link href="/market" className="store-name">دليل لفتة</Link>
      <p className="muted small">عيادات وصالونات ومحلات وخدمات في كل مصر، كلمهم على طول.</p>
    </header>
  );
}

export function MarketFooter() {
  return <footer className="store-foot muted small">عندك نشاط؟ <a href="/signup">سجّل في لفتة</a> واظهر في الدليل.</footer>;
}
