/**
 * Shared price parsing, formatting, and discount calculation helpers.
 * Ensures NaN, undefined, or null are never rendered in the UI.
 */

export const parseNumericPrice = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const cleaned = String(value).replace(/[₹,\s]/g, '').trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
};

export const formatINR = (amount) => {
  const num = parseNumericPrice(amount);
  if (num === null) return null;
  return `₹${num.toLocaleString('en-IN')}`;
};

export const calculateDiscountPercentage = (sellingPrice, originalPrice) => {
  const sell = parseNumericPrice(sellingPrice);
  const orig = parseNumericPrice(originalPrice);
  if (sell === null || orig === null || orig <= 0 || orig <= sell) {
    return 0;
  }
  return Math.round(((orig - sell) / orig) * 100);
};

export const getProductPricing = (product) => {
  if (!product) {
    return {
      sellingPrice: null,
      originalPrice: null,
      discountPercentage: 0,
      hasDiscount: false,
      displayPrice: null,
      displayOriginalPrice: null
    };
  }

  const sellingPrice =
    parseNumericPrice(product.price) ?? parseNumericPrice(product.startingPrice);
  const originalPrice = parseNumericPrice(product.originalPrice);

  const hasDiscount =
    sellingPrice !== null && originalPrice !== null && originalPrice > sellingPrice;

  const discountPercentage = hasDiscount
    ? calculateDiscountPercentage(sellingPrice, originalPrice)
    : 0;

  let displayPrice = null;
  if (sellingPrice !== null) {
    displayPrice = formatINR(sellingPrice);
  } else if (
    typeof product.startingPrice === 'string' &&
    product.startingPrice.trim() &&
    product.startingPrice.trim().toLowerCase() !== 'null' &&
    product.startingPrice.trim().toLowerCase() !== 'undefined' &&
    product.startingPrice.trim().toLowerCase() !== 'nan'
  ) {
    displayPrice = product.startingPrice.trim();
  }

  const displayOriginalPrice = hasDiscount ? formatINR(originalPrice) : null;

  return {
    sellingPrice,
    originalPrice,
    discountPercentage,
    hasDiscount,
    displayPrice,
    displayOriginalPrice
  };
};
