export type TilePoint = {
  x: number;
  y: number;
};

export const LOCAL_FALLBACK_TILE_SIZE = 256;
export const LOCAL_FALLBACK_TILE_ZOOM = 14;
export const LOCAL_FALLBACK_MIN_ZOOM = 11;
export const LOCAL_FALLBACK_MAX_ZOOM = 16;

export function getTilePoint(
  point: { latitude: number; longitude: number },
  zoom: number,
): TilePoint {
  const scale = 2 ** zoom;
  const latRad = (point.latitude * Math.PI) / 180;

  return {
    x: ((point.longitude + 180) / 360) * scale,
    y:
      ((1 -
        Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) /
        2) *
      scale,
  };
}

export function getPointFromTilePoint(point: TilePoint, zoom: number) {
  const scale = 2 ** zoom;
  const longitude = (point.x / scale) * 360 - 180;
  const mercatorY = Math.PI * (1 - (2 * point.y) / scale);
  const latitude = (Math.atan(Math.sinh(mercatorY)) * 180) / Math.PI;

  return {
    latitude,
    longitude,
  };
}
