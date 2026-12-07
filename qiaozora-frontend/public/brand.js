const chineseName = "宙桥";
const englishName = "QIAOZORA";

export const PRODUCT_NAME = `${chineseName} ${englishName}`;
export const PRODUCT_ICON = "./qiaozora.png";
export const PRODUCT_ICON_LIGHT = "./qiaozora-light.svg";
export const productWordmark = `<span lang="zh-CN">${chineseName}</span> <span class="brand-caption" lang="en">${englishName}</span>`;

// 品牌图标跟随界面主题：深色主题用原深色图标，浅色主题由 brand-theme.css
// 把 .product-icon 换成浅色版 qiaozora-light.svg（始终深色的官网 / 登录
// 表面除外）。「系统」已由 applyTheme 解析为实际深 / 浅，无需单独处理。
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
