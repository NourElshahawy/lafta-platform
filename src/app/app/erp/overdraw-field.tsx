/**
 * Shown on payment forms to people who hold payment.overdraw: why this payment
 * may go beyond the cash or bank book balance. It goes to review with the payment.
 */
export function OverdrawField({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    // A field with its own label (not a placeholder that says what it is): its text is never cut.
    <label title="لو الدفعة أكبر من رصيد الدفاتر، هتعدي بصلاحيتك وتروح للمراجعة">السبب لو الدفعة أكبر من الرصيد
      <input name="overdrawReason" maxLength={500} placeholder="اختياري" aria-label="سبب الصرف بأكتر من رصيد الخزنة أو البنك" />
    </label>
  );
}
