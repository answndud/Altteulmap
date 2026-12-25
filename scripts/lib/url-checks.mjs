export function assertHttpsUrl(value, label) {
  if (!value) {
    throw new Error(`${label} is missing`);
  }

  const url = new URL(value);

  if (url.protocol !== "https:") {
    throw new Error(`${label} must use https`);
  }

  return url.origin;
}
