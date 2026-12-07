const chineseName = "宙桥";
const englishName = "QIAOZORA";

export const PRODUCT_NAME = `${chineseName} ${englishName}`;
export const PRODUCT_ICON = "./qiaozora.png";
export const PRODUCT_ICON_LIGHT = "./qiaozora-light.svg";
export const productWordmark = `<span lang="zh-CN">${chineseName}</span> <span class="brand-caption" lang="en">${englishName}</span>`;

// 工作台品牌图标跟随界面主题改单色：brand-theme.css 把 .product-icon
// 换成单色版（浅色 qiaozora-mono-on-light.svg 深灰近黑，深色 / 玻璃
// qiaozora-mono-on-dark.svg 近白；始终彩色的官网 / 登录表面除外）。
// 「系统」已由 applyTheme 解析为实际深 / 浅，无需单独处理。
// PRODUCT_ICON_LIGHT 仅供浏览器标签页 favicon，行为不变。
export function productIcon(className) {
  return `<img class="product-icon ${className}" src="${PRODUCT_ICON}" width="192" height="192" alt="" draggable="false" />`;
}

// 浏览器标签页图标与界面主题一致：浅色用浅色版 SVG，深色与玻璃（深底）用原图标。
export function syncProductFavicon(theme) {
  const link = document.querySelector('link[rel~="icon"]');
  if (!link) return;
  const light = theme === "light";
  link.href = light ? PRODUCT_ICON_LIGHT : PRODUCT_ICON;
  link.type = light ? "image/svg+xml" : "image/png";
}
