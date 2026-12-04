export function el(tag, props = {}, children = []) {
  const element = document.createElement(tag);

  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "text") {
      element.textContent = String(value);
    } else if (name === "className") {
      element.className = String(value);
    } else if (name === "style" && typeof value === "object") {
      Object.assign(element.style, value);
    } else if (name.startsWith("on") && typeof value === "function") {
      element.addEventListener(name.slice(2).toLowerCase(), value);
    } else if (name === "dataset" && typeof value === "object") {
      for (const [key, dataValue] of Object.entries(value)) {
        element.dataset[key] = String(dataValue);
      }
    } else {
      element.setAttribute(name, String(value));
    }
  }

  for (const child of Array.isArray(children) ? children : [children]) {
    if (child !== undefined && child !== null) {
      element.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
  }

  return element;
}

export function formatNaira(priceCents) {
  const naira = priceCents / 100;
  return `₦${new Intl.NumberFormat("en-NG", {
    maximumFractionDigits: 0
  }).format(naira)}`;
}
