// Dynamic theme — applied via CSS vars on :root by theme applier in App.jsx
// T reads from CSS vars at runtime, so ALL components get updated when theme changes.

const cssVar = (v) => `var(--${v})`;

export const T = {
  bg0:        cssVar("bg0"),
  bg1:        cssVar("bg1"),
  bg2:        cssVar("bg2"),
  bg3:        cssVar("bg3"),
  bg4:        cssVar("bg4"),
  border:     cssVar("border"),
  borderHi:   cssVar("borderHi"),
  teal:       cssVar("teal"),
  tealDark:   cssVar("tealDark"),
  tealSoft:   cssVar("tealSoft"),
  tealGlow:   cssVar("tealGlow"),
  btnText:    cssVar("btnText"),
  white:      cssVar("white"),
  whiteOff:   cssVar("whiteOff"),
  whiteDim:   cssVar("whiteDim"),
  whiteFade:  cssVar("whiteFade"),
  green:      cssVar("green"),
  greenS:     cssVar("greenS"),
  amber:      cssVar("amber"),
  amberS:     cssVar("amberS"),
  red:        cssVar("red"),
  redS:       cssVar("redS"),
  link:       cssVar("link"),
  linkOnMe:   cssVar("linkOnMe"),
  grad:       cssVar("grad"),
};

export const THEMES = {
  light: {
    id: "light", label: "Light", icon: "☀️", preview: ["#FFFFFF","#111111","#F4F4F5"],
    bg0:"#FAFAFA",bg1:"#FFFFFF",bg2:"#F4F4F5",bg3:"#ECECEE",bg4:"#E4E4E7",
    border:"#E4E4E7",borderHi:"#D4D4D8",
    teal:"#111111",tealDark:"#000000",tealSoft:"rgba(17,17,17,.06)",tealGlow:"rgba(17,17,17,.03)",
    btnText:"#FFFFFF",
    white:"#09090B",whiteOff:"#3F3F46",whiteDim:"#71717A",whiteFade:"#A1A1AA",
    
    // PREMIUM TOKENS
    gold: "#B45309",
    platinum: "#E4E4E7",
    bronze: "#92400E",
    
    green:"#15803D",greenS:"rgba(21,128,61,.08)",
    amber:"#B45309",amberS:"rgba(180,83,9,.08)",
    red:"#B91C1C",redS:"rgba(185,28,28,.08)",
    link:"#2563EB",linkOnMe:"#7DD3FC",
    grad:"linear-gradient(135deg,#09090B,#27272A)",
  },
  matte: {
    id: "matte", label: "Negro Mate", icon: "🖤", preview: ["#000000","#D4D4D8","#171717"],
    bg0:"#000000",bg1:"#0A0A0A",bg2:"#121212",bg3:"#1A1A1A",bg4:"#262626",
    border:"#1A1A1A",borderHi:"#262626",
    teal:"#E5E5E5",tealDark:"#FFFFFF",tealSoft:"rgba(229,229,229,.15)",tealGlow:"rgba(229,229,229,.05)",
    btnText:"#000",
    white:"#FFFFFF",whiteOff:"#A3A3A3",whiteDim:"#737373",whiteFade:"#525252",
    green:"#10B981",greenS:"rgba(16,185,129,.12)",
    amber:"#F59E0B",amberS:"rgba(245,158,11,.12)",
    red:"#EF4444",redS:"rgba(239,68,68,.12)",
    link:"#60A5FA",linkOnMe:"#1D4ED8",
    grad:"linear-gradient(135deg,#737373,#E5E5E5)",
  },
};

export function resolveThemeId(themeId) {
  if (themeId === "matte") return "matte";
  if (themeId === "light") return "light";
  if (["dark", "midnight", "violet", "emerald", "sapphire"].includes(themeId)) return "matte";
  return "light";
}

export function applyTheme(themeId) {
  const resolved = resolveThemeId(themeId);
  const th = THEMES[resolved] || THEMES.light;
  const root = document.documentElement;
  const keys = ["bg0","bg1","bg2","bg3","bg4","border","borderHi","teal","tealDark","tealSoft","tealGlow","btnText","white","whiteOff","whiteDim","whiteFade","green","greenS","amber","amberS","red","redS","link","linkOnMe","grad"];
  keys.forEach(k => root.style.setProperty(`--${k}`, th[k]));
  root.style.colorScheme = resolved === "matte" ? "dark" : "light";
}
