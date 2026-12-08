export const COLOUR_NAMES = [
  'red', 'salmon', 'peach', 'mustard', 'moss', 'teal', 'blue', 'slate', 'lavender', 'violet',
  'cream', 'white', 'coral', 'pink', 'leaf', 'mint', 'sky', 'lilac', 'plum',
] as const;
export type ColourName = (typeof COLOUR_NAMES)[number];

const BODY: Record<string, ColourName> = {
  '#e05c46': 'red', '#f08a8a': 'salmon', '#f4a27c': 'peach', '#e2b034': 'mustard',
  '#7c9a4a': 'moss', '#35bdb6': 'teal', '#5aa9e6': 'blue', '#6c7a9e': 'slate',
  '#b79ae8': 'lavender', '#7a5ad0': 'violet', '#f6e3be': 'cream', '#f4f1f6': 'white',
};

const ACCENT: Record<string, ColourName> = {
  '#e2b034': 'mustard', '#f8e8be': 'cream', '#ff6a55': 'coral', '#f7a1c0': 'pink',
  '#9ccb3c': 'leaf', '#8fe3c8': 'mint', '#8ccbf2': 'sky', '#c9b3f5': 'lilac',
  '#fffdf4': 'white', '#5b4a7a': 'plum',
};

export function colourName(hex: string, set: 'body' | 'accent'): ColourName | null {
  return (set === 'body' ? BODY : ACCENT)[hex.toLowerCase()] ?? null;
}
