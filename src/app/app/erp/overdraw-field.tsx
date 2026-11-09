/**
 * Shown on payment forms to people who hold payment.overdraw: why this payment
 * may go beyond the cash or bank book balance. It goes to review with the payment.
 */
export function OverdrawField({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <input name="overdrawReason" maxLength={500} placeholder="لو أكبر من الرصيد: السبب"
      aria-label="سبب الصرف بأكتر من رصيد الخزنة أو البنك" title="لو الدفعة أكبر من رصيد الدفاتر، هتعدي بصلاحيتك وتروح للمراجعة" />
  );
}
