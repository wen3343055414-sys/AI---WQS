const chineseName = "宙桥";
const englishName = "QIAOZORA";

export const PRODUCT_NAME = `${chineseName} ${englishName}`;
export const PRODUCT_ICON = "./qiaozora.png";
export const productWordmark = `<span lang="zh-CN">${chineseName}</span> <span class="brand-caption" lang="en">${englishName}</span>`;

export function productIcon(className) {
  return `<img class="${className}" src="${PRODUCT_ICON}" width="192" height="192" alt="" draggable="false" />`;
}
