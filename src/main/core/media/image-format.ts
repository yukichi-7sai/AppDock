import { hostText } from '../../../shared/i18n';
import { svgSource, validateSvg } from '../../../shared/svg-image';
export interface DecodedImage {
  width: number;
  height: number;
  thumbnail: string;
  circle: string;
}
export function imageFormat(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return 'webp';
  const text = bytes.toString('utf8');
  if (svgSource(text)) {
    validateSvg(text);
    return 'svg';
  }
  throw Error(hostText('services.registeredImages.selectFormat'));
}
