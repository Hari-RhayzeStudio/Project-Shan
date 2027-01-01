import type { CatalogEntry } from '../types';
import { isValidGs1CheckDigit } from './manifestService';


const PROJECT_SHAN_CATALOG: Record<string, CatalogEntry> = {
  "788821004208": { barcode: "788821004208", name: "Shan", description: "BERYANI RICE" },
  "788821039149": { barcode: "788821039149", name: "Shan", description: "PASANDA MASALA" },
  "788821029027": { barcode: "788821029027", name: "Shan", description: "TIKKIYA KABAB MASALA" },
  "788821022363": { barcode: "788821022363", name: "Shan", description: "CHICKEN NUGGETS" },
  "788821036025": { barcode: "788821036025", name: "Shan", description: "CHAPLI KABAB" },
  "788821089090": { barcode: "788821089090", name: "Shan", description: "CHICKEN JALFREZI" },
  "788821096098": { barcode: "788821096098", name: "Shan", description: "CHICKEN HANDI" },
  "788821017642": { barcode: "788821017642", name: "Shan", description: "PALAK PANEER" },
  "788821022295": { barcode: "788821022295", name: "Shan", description: "MALAI BOTI" },
  "788821097095": { barcode: "788821097095", name: "Shan", description: "GARLIC POWDER" },
  "788821051028": { barcode: "788821051028", name: "Shan", description: "TURMERIC POWDER" },
  "788821037145": { barcode: "788821037145", name: "Shan", description: "CORIANDER POWDER" },
  "788821047090": { barcode: "788821047090", name: "Shan", description: "RED CHILLI POWDER" },
  "788821103055": { barcode: "788821103055", name: "Shan", description: "KASURI METHI" },
  "788821001801": { barcode: "788821001801", name: "Shan", description: "INDONESIAN SATAY" },
  "788821095091": { barcode: "788821095091", name: "Shan", description: "MEAT AND VEGETABLES" },
  "788821078056": { barcode: "788821078056", name: "Shan", description: "CHICKEN WHITE KORMA" },
  "788821110053": { barcode: "788821110053", name: "Shan", description: "CHICKEN WHITE KARAHI" },
  "788821102027": { barcode: "788821102027", name: "Shan", description: "MEAT MASALA" },
  "788821118141": { barcode: "788821118141", name: "Shan", description: "STEW/DOPYAZA MASALA" },
  "788821002020": { barcode: "788821002020", name: "Shan", description: "MURGH CHOLAY" },
  "788821088055": { barcode: "788821088055", name: "Shan", description: "MEAT TENDERIZER" },
  "788821099099": { barcode: "788821099099", name: "Shan", description: "TIKKA" },
  "788821004260": { barcode: "788821004260", name: "Shan", description: "SAMBOSA" },
  "788821004246": { barcode: "788821004246", name: "Shan", description: "KABULI RICE" },
  "788821004215": { barcode: "788821004215", name: "Shan", description: "BUKHARI RICE" },
  "788821004239": { barcode: "788821004239", name: "Shan", description: "FISH" },
  "788821004291": { barcode: "788821004291", name: "Shan", description: "KABSA RICE" },
  "788821014023": { barcode: "788821014023", name: "Shan", description: "DAHI BARA CHAAT" },
  "788821008022": { barcode: "788821008022", name: "Shan", description: "LAHORI FISH" },
  "788821037183": { barcode: "788821037183", name: "Shan", description: "LAHORI CHARGA" },
  "788821023148": { barcode: "788821023148", name: "Shan", description: "SHAMI KABAB" },
  "788821004253": { barcode: "788821004253", name: "Shan", description: "MANDHI" },
  "788821004284": { barcode: "788821004284", name: "Shan", description: "SHISH TAOUK" },
  "788821043146": { barcode: "788821043146", name: "Shan", description: "AALOO BHAJI" },
  "788821071019": { barcode: "788821071019", name: "Shan", description: "KUNNA" },
  "788821007544": { barcode: "788821007544", name: "Shan", description: "CHICKEN 65" },
  "788821001658": { barcode: "788821001658", name: "Shan", description: "CHINESE CHOP SUEY" },
  "788821001788": { barcode: "788821001788", name: "Shan", description: "FILLIPINO BEEF STEAK" },
  "788821060051": { barcode: "788821060051", name: "Shan", description: "FISH BIRYANI" },
  "788821042026": { barcode: "788821042026", name: "Shan", description: "MEMONI MUTTON BIRYANI" },
  "788821112095": { barcode: "788821112095", name: "Shan", description: "SPECIAL BRAIN MASALA" },
  "788821017024": { barcode: "788821017024", name: "Shan", description: "FRUIT CHAAT" },
  "788821025142": { barcode: "788821025142", name: "Shan", description: "EGG SEASONING" },
  "788821022288": { barcode: "788821022288", name: "Shan", description: "RESHMI KABAB" },
  "788821022332": { barcode: "788821022332", name: "Shan", description: "AFGHANI CHICKEN" },
  "788821070142": { barcode: "788821070142", name: "Shan", description: "ROGAN JOSH" },
  "788821015143": { barcode: "788821015143", name: "Shan", description: "PAYA" },
  "788821101051": { barcode: "788821101051", name: "Shan", description: "PANI PURI MASALA" },
  "788821049186": { barcode: "788821049186", name: "Shan", description: "PAV BHAJI" },
  "788821024503": { barcode: "788821024503", name: "Shan", description: "VEG 65" },
  "788821024497": { barcode: "788821024497", name: "Shan", description: "SHAHI PANEER" },
  "788821017604": { barcode: "788821017604", name: "Shan", description: "KITCHEN KING" },
  "788821024022": { barcode: "788821024022", name: "Shan", description: "KOFTA" },
  "788821119025": { barcode: "788821119025", name: "Shan", description: "KAT A KAT" },
  "788821032027": { barcode: "788821032027", name: "Shan", description: "KARACHI BEEF BIRYANI" },
  "788821067142": { barcode: "788821067142", name: "Shan", description: "HALEEM" },
  "788821115010": { barcode: "788821115010", name: "Shan", description: "FRIED CHOPS / STEAKS" },
  "788821066022": { barcode: "788821066022", name: "Shan", description: "CHICKEN GINGER" },
  "788821027023": { barcode: "788821027023", name: "Shan", description: "CHANA CHAAT" },
  "788821094056": { barcode: "788821094056", name: "Shan", description: "CHANA MASALA" },
  "788821028051": { barcode: "788821028051", name: "Shan", description: "CHICKEN BROAST" },
  "788821024473": { barcode: "788821024473", name: "Shan", description: "PANEER BUTTER" },
  "788821024480": { barcode: "788821024480", name: "Shan", description: "RAJMA MASALA" },
  "788821017819": { barcode: "788821017819", name: "Shan", description: "VEGETABLE BIRYANI" },
  "788821011145": { barcode: "788821011145", name: "Shan", description: "KARAHI" },
  "788821046062": { barcode: "788821046062", name: "Shan", description: "HUNTER BEEF" },
  "788821034021": { barcode: "788821034021", name: "Shan", description: "MALAY CHICKEN BIRYANI" },
  "788821030016": { barcode: "788821030016", name: "Shan", description: "TANDOORI MASALA" },
  "788821122124": { barcode: "788821122124", name: "Shan", description: "BIRYANI" },
  "788821001146": { barcode: "788821001146", name: "Shan", description: "SPECIAL BOMBAY BIRYANI" },
  "788821041142": { barcode: "788821041142", name: "Shan", description: "PILAU BIRYANI" },
  "788821019141": { barcode: "788821019141", name: "Shan", description: "SINDHI BIRYANI" },
  "788821073143": { barcode: "788821073143", name: "Shan", description: "CURRY POWDER" },
  "788821012029": { barcode: "788821012029", name: "Shan", description: "TIKKA SEEKH KABAB" },
  "788821073037": { barcode: "788821073037", name: "Shan", description: "VEGETABLE MASALA" },
  "788821035141": { barcode: "788821035141", name: "Shan", description: "SEEKH KABAB" },
  "788821026040": { barcode: "788821026040", name: "Shan", description: "CHAAT MASALA" },
  "788821005144": { barcode: "788821005144", name: "Shan", description: "NIHARI" },
  "788821003140": { barcode: "788821003140", name: "Shan", description: "KORMA" },
  "788821021144": { barcode: "788821021144", name: "Shan", description: "ACHAR GOSHT" },
  "788821007148": { barcode: "788821007148", name: "Shan", description: "CHICKEN MASALA" },
  "788821013149": { barcode: "788821013149", name: "Shan", description: "CHICKEN TIKKA" },
  "788821106056": { barcode: "788821106056", name: "Shan", description: "BUTTER CHICKEN" },
  "788821069016": { barcode: "788821069016", name: "Shan", description: "DAAL MASALA" },
  "788821022325": { barcode: "788821022325", name: "Shan", description: "CHICKEN LOLLIPOP" },
  "788821033147": { barcode: "788821033147", name: "Shan", description: "KEEMA" },
  "788821044020": { barcode: "788821044020", name: "Shan", description: "BIHARI KABAB" },
  "788821009142": { barcode: "788821009142", name: "Shan", description: "FRIED FISH" },
  "788821038029": { barcode: "788821038029", name: "Shan", description: "PUNJABI YAKHNI PILAU" },
};

export function lookupLocalCatalog(barcode: string): CatalogEntry | null {
  return PROJECT_SHAN_CATALOG[barcode.trim()] ?? null;
}

export function buildPhotoFileName(
  name: string,
  description: string,
  fileKey: string,
  originalName: string,
  mimeType: string
): string {
  const clean = (s: string) =>
    s
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

  const extFromName = originalName.includes('.')
    ? originalName.split('.').pop()?.toLowerCase()
    : '';
  const ext =
    extFromName === 'png' || mimeType === 'image/png'
      ? 'png'
      : extFromName === 'jpeg'
        ? 'jpeg'
        : 'jpg';

  return `${clean(name)}_${clean(description)}_${fileKey}.${ext}`;
}

export interface BarcodeValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export function validateBarcode(rawInput: string): BarcodeValidationResult {
  const trimmed = rawInput.trim();

  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Please scan or enter a barcode.' };
  }

  // Reject non-digits instead of silently stripping them
  if (!/^\d+$/.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Barcode must contain digits only (no letters or symbols).',
    };
  }

  if (![8, 12, 13, 14].includes(trimmed.length)) {
    return {
      valid: false,
      normalized: trimmed,
      error: `Invalid GTIN length (${trimmed.length} digits). Must be 8, 12, 13, or 14 digits.`,
    };
  }

  if (!isValidGs1CheckDigit(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Invalid GS1 Modulo-10 check digit. Check the label and rescan.',
    };
  }

  return { valid: true, normalized: trimmed };
}