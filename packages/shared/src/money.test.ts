import { describe, expect, it } from "vitest";
import {
  STANDARD_VAT_RATE_BP,
  allocateByWeights,
  divHalfEven,
  formatAmountText,
  formatIls,
  formatMoney,
  wholeShekels,
  netFromGrossAgorot,
  parseShekelInput,
  ungroupAmount,
  hasBadComma,
  rateFractionToBp,
  roundedProfitAgorot,
  shekelsToAgorot,
} from "./money.ts";

describe("divHalfEven", () => {
  it("rounds a tie to the even quotient", () => {
    expect(divHalfEven(1n, 2n)).toBe(0n);
    expect(divHalfEven(3n, 2n)).toBe(2n);
    expect(divHalfEven(5n, 2n)).toBe(2n);
    expect(divHalfEven(7n, 2n)).toBe(4n);
  });

  it("rounds a non-tie toward the nearer integer", () => {
    expect(divHalfEven(2n, 3n)).toBe(1n);
    expect(divHalfEven(1n, 3n)).toBe(0n);
  });

  it("rejects a non-positive divisor and a negative numerator", () => {
    expect(() => divHalfEven(1n, 0n)).toThrow(/denominator/);
    expect(() => divHalfEven(1n, -2n)).toThrow(/denominator/);
    expect(() => divHalfEven(-1n, 2n)).toThrow(/numerator/);
  });
});

describe("shekelsToAgorot", () => {
  it("parses a decimal string with half-to-even agorot", () => {
    expect(shekelsToAgorot("1.005")).toBe(100n);
    expect(shekelsToAgorot("1.015")).toBe(102n);
    expect(shekelsToAgorot("25960")).toBe(2_596_000n);
    expect(shekelsToAgorot("-10.01")).toBe(-1001n);
  });

  it("does not use binary float times one hundred", () => {
    expect(shekelsToAgorot(1.005)).toBe(100n);
    expect(shekelsToAgorot(10.01)).toBe(1001n);
  });
});

describe("netFromGrossAgorot", () => {
  it("divides a VAT-registered gross by the given rate", () => {
    expect(netFromGrossAgorot(2_596_000n, STANDARD_VAT_RATE_BP)).toBe(2_200_000n);
    expect(rateFractionToBp(0.18)).toBe(STANDARD_VAT_RATE_BP);
  });

  it("keeps the gross amount when the rate is zero", () => {
    expect(netFromGrossAgorot(960_000n, 0)).toBe(960_000n);
  });

  it("preserves a credit sign", () => {
    expect(netFromGrossAgorot(-118_000n, STANDARD_VAT_RATE_BP)).toBe(-100_000n);
  });

  it("rounds a non-exact gross to agorot", () => {
    expect(netFromGrossAgorot(1001n, STANDARD_VAT_RATE_BP)).toBe(848n);
  });
});

describe("allocateByWeights", () => {
  it("splits worker-days without losing an agora", () => {
    const parts = allocateByWeights(1_600_000n, [8, 24, 8]);
    expect(parts).toEqual([320_000n, 960_000n, 320_000n]);
    expect(parts.reduce((sum, part) => sum + part, 0n)).toBe(1_600_000n);
  });

  it("preserves a negative total", () => {
    expect(allocateByWeights(-100n, [1, 1])).toEqual([-50n, -50n]);
  });

});

describe("formatAmountText", () => {
  it("formats ILS and USD with expense minus, income plus, and zero expense without a sign", () => {
    expect(formatAmountText(125_000n, "USD", { direction: "expense" })).toBe("−$1,250");
    expect(formatAmountText(125_000n, "ILS", { direction: "expense" })).toBe("−₪1,250");
    expect(formatAmountText(125_000n, "USD", { direction: "income", plus: true })).toBe("+$1,250");
    expect(formatAmountText(125_000n, "USD", { direction: "income" })).toBe("$1,250");
    expect(formatAmountText(0n, "USD", { direction: "expense" })).toBe("$0");
    expect(formatAmountText(0n, "ILS", { direction: "expense" })).toBe("₪0");
    expect(formatAmountText(-125_000n, "USD")).toBe("−$1,250");
    expect(formatAmountText(1_234n, "USD", { direction: "expense", detail: true })).toBe("−$12.34");
    expect(formatAmountText(10_000n, "EUR")).toBe("EUR 100");
  });

  it("writes a whole figure of 100,000 or more in K, M or B when compact", () => {
    const compact = (major: number, currency = "USD") => formatAmountText(BigInt(major) * 100n, currency, { compact: true });
    expect(compact(99_999)).toBe("$99,999");
    expect(compact(100_000)).toBe("$100K");
    expect(compact(142_418)).toBe("$142K");
    expect(compact(999_400)).toBe("$999K");
    expect(compact(999_600)).toBe("$1M");
    expect(compact(1_234_567)).toBe("$1.23M");
    expect(compact(1_500_000, "ILS")).toBe("₪1.5M");
    expect(compact(12_345_678)).toBe("$12.3M");
    expect(compact(2_000_000_000)).toBe("$2B");
    expect(formatAmountText(-14_241_800n, "USD", { compact: true })).toBe("−$142K");
    expect(formatAmountText(14_241_850n, "USD", { compact: true, detail: true })).toBe("$142,418.50");
  });

  it("starts the K, M or B from compactFrom when given (FLOW-1082)", () => {
    const short = (major: number) => formatAmountText(BigInt(major) * 100n, "USD", { compact: true, compactFrom: 1_000 });
    expect(short(990)).toBe("$990");
    expect(short(1_000)).toBe("$1K");
    expect(short(12_400)).toBe("$12.4K");
    expect(short(30_000)).toBe("$30K");
    expect(short(1_234_567)).toBe("$1.23M");
    expect(formatAmountText(3_000_000n, "USD", { compactFrom: 1_000 })).toBe("$30,000");
  });

  it("never signs a figure that rounds to zero", () => {
    expect(formatAmountText(-30n, "ILS", { direction: "expense" })).toBe("₪0");
    expect(formatAmountText(50n, "USD", { direction: "expense" })).toBe("$0");
    expect(formatAmountText(30n, "USD", { direction: "income", plus: true })).toBe("$0");
    expect(formatAmountText(-30n, "USD")).toBe("$0");
    expect(formatAmountText(-30n, "ILS")).toBe("₪0");
    expect(formatMoney(-30n, "USD")).toBe("$0");
    expect(formatAmountText(-30n, "ILS", { direction: "expense", detail: true })).toBe("−₪0.30");
    expect(formatAmountText(-150n, "USD", { direction: "expense" })).toBe("−$2");
  });
});

describe("formatIls", () => {
  it("puts the shekel sign before the digits", () => {
    expect(formatIls(20_000_000n)).toBe("₪200,000");
    expect(formatIls(-1_000_000n)).toBe("−₪10,000");
    expect(formatIls(-30n)).toBe("₪0");
    expect(formatIls(-30n, { agorot: true })).toBe("−₪0.30");
  });

  it("keeps a non-zero agora remainder only when asked", () => {
    expect(formatIls(10050n, { agorot: true })).toBe("₪100.50");
    expect(formatIls(10000n, { agorot: true })).toBe("₪100");
    expect(formatIls(-10050n, { agorot: true })).toBe("−₪100.50");
  });
});

describe("parseShekelInput", () => {
  it("accepts the grouped display a money field shows after blur", () => {
    expect(parseShekelInput("12,000")).toBe(1_200_000n);
    expect(parseShekelInput("1,000.50")).toBe(100_050n);
    expect(shekelsToAgorot("12,000")).toBe(1_200_000n);
  });
});

describe("roundedProfitAgorot", () => {
  it("equals rounded income minus rounded expenses", () => {
    // 1.50 rounds to 2, 0.50 rounds to 0. The raw net 1.00 would show as ₪1.
    expect(formatIls(roundedProfitAgorot(150n, 50n))).toBe("₪2");
    expect(formatMoney(10_000n, "USD")).toBe("$100");
    expect(formatMoney(1_234n, "USD", { agorot: true })).toBe("$12.34");
    expect(formatMoney(-1_234n, "USD", { agorot: true })).toBe("−$12.34");
    expect(formatMoney(10_000n)).toBe("₪100");
    expect(wholeShekels(roundedProfitAgorot(150n, 50n))).toBe(2);
  });
});

// FLOW-1453: a comma or a space in an amount is a thousands separator, or the amount is refused.
describe("ungroupAmount", () => {
  it.each([
    ["300", "300"],
    ["300.50", "300.50"],
    [" 007 ", "007"],
    ["1,500", "1500"],
    ["1,234.50", "1234.50"],
    ["-12,345", "-12345"],
    ["123,456,789.01", "123456789.01"],
    ["1 234.50", "1234.50"],
    ["1\u00a0234\u00a0567", "1234567"],
  ])("reads %j as %j", (text, plain) => {
    expect(ungroupAmount(text)).toBe(plain);
    expect(hasBadComma(text)).toBe(false);
  });

  it.each(["300,00", "12,5", "0,500", "0300,000", "1234,567", "1,23,456", "1,234,5", "300,", ",", "1.234,50", "1,234 567", "300, 00"])(
    "refuses %j",
    (text) => {
      expect(ungroupAmount(text)).toBeNull();
      expect(hasBadComma(text)).toBe(true);
      expect(() => parseShekelInput(text)).toThrow("invalid decimal");
    },
  );

  it("refuses spaces that are not thousands, and does not call them a comma", () => {
    expect(ungroupAmount("12 34")).toBeNull();
    expect(hasBadComma("12 34")).toBe(false);
  });

  it("refuses the Arabic decimal mark, and a bad comma behind a currency sign", () => {
    expect(hasBadComma("300\u066b00")).toBe(true);
    expect(() => parseShekelInput("300\u066b00")).toThrow("invalid decimal");
    expect(hasBadComma("₪300,00")).toBe(true);
    expect(hasBadComma("₪1,500")).toBe(false);
  });
});
