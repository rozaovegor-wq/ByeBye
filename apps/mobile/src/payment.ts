/** Веб-версия: страница оплаты в той же вкладке, возврат — на экран оплаты заказа. */
export function openPaymentInTab(url: string, orderId: string) {
  const sep = url.includes('?') ? '&' : '?';
  window.location.href = `${url}${sep}return=${encodeURIComponent(`/payment/${orderId}`)}`;
}
