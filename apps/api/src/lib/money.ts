/**
 * Деньги — целые тенге. Сбор добавляется к цене оператора и платит его покупатель.
 * Пример: 400 000 ₸ × 1,04 = 416 000 ₸.
 */
export function buyerPrice(operatorPriceKzt: number, feeRate: number): number {
  // Считаем в сотых долях процента, чтобы избежать ошибок дробей (0.04 * 3 и т. п.)
  const rateBp = Math.round(feeRate * 10_000);
  return Math.round((operatorPriceKzt * (10_000 + rateBp)) / 10_000);
}

export interface OrderAmounts {
  totalKzt: number;
  operatorAmountKzt: number;
  feeAmountKzt: number;
}

export function orderAmounts(operatorPriceKzt: number, buyerPriceKzt: number, travelers: number): OrderAmounts {
  const totalKzt = buyerPriceKzt * travelers;
  const operatorAmountKzt = operatorPriceKzt * travelers;
  return { totalKzt, operatorAmountKzt, feeAmountKzt: totalKzt - operatorAmountKzt };
}
