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
  grad:       cssVar("grad"),
};

export const THEMES = {
  dark: {
    id: "dark", label: "Dark Pro", icon: "🌑", preview: ["#0B111E","#0D9488","#10B981"],
    bg0:"#0B111E",bg1:"#111827",bg2:"#182234",bg3:"#1F2937",bg4:"#334155",
    border:"#1E293B",borderHi:"#334155",
    teal:"#0D9488",tealDark:"#0F766E",tealSoft:"rgba(13,148,136,.12)",tealGlow:"rgba(13,148,136,.06)",
    btnText:"#FFFFFF",
    white:"#F8FAFC",whiteOff:"#CBD5E1",whiteDim:"#94A3B8",whiteFade:"#64748B",
    green:"#10B981",greenS:"rgba(16,185,129,.12)",
    amber:"#F59E0B",amberS:"rgba(245,158,11,.12)",
    red:"#EF4444",redS:"rgba(239,68,68,.12)",
    grad:"linear-gradient(135deg,#0F172A,#0D9488)",
  },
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
    grad:"linear-gradient(135deg,#09090B,#27272A)",
  },
  midnight: {
    id: "midnight", label: "Midnight Blue", icon: "🌌", preview: ["#02040F","#38BDF8","#34D399"],
    bg0:"#02040F",bg1:"#070D1A",bg2:"#0C1527",bg3:"#121E34",bg4:"#1B2C4A",
    border:"#162035",borderHi:"#1E3050",
    teal:"#38BDF8",tealDark:"#0EA5E9",tealSoft:"rgba(56,189,248,.10)",tealGlow:"rgba(56,189,248,.05)",
    btnText:"#FFF",
    white:"#E8F0FE",whiteOff:"#C5D5F0",whiteDim:"#7B9FCC",whiteFade:"#4D6F99",
    green:"#34D399",greenS:"rgba(52,211,153,.12)",
    amber:"#FBBF24",amberS:"rgba(251,191,36,.12)",
    red:"#F87171",redS:"rgba(248,113,113,.12)",
    grad:"linear-gradient(135deg,#38BDF8,#818CF8)",
  },
  violet: {
    id: "violet", label: "Violet Dusk", icon: "🟣", preview: ["#0D0321","#A78BFA","#34D399"],
    bg0:"#0D0321",bg1:"#130630",bg2:"#1A0A3E",bg3:"#200E4F",bg4:"#2D1570",
    border:"#1F0E45",borderHi:"#2D1570",
    teal:"#A78BFA",tealDark:"#7C3AED",tealSoft:"rgba(167,139,250,.12)",tealGlow:"rgba(167,139,250,.05)",
    btnText:"#FFF",
    white:"#EDE9FE",whiteOff:"#C4B5FD",whiteDim:"#8B5CF6",whiteFade:"#6D28D9",
    green:"#34D399",greenS:"rgba(52,211,153,.12)",
    amber:"#FBBF24",amberS:"rgba(251,191,36,.12)",
    red:"#F87171",redS:"rgba(248,113,113,.12)",
    grad:"linear-gradient(135deg,#7C3AED,#EC4899)",
  },
  emerald: {
    id: "emerald", label: "Emerald", icon: "💚", preview: ["#022C22","#34D399","#60A5FA"],
    bg0:"#022C22",bg1:"#064E3B",bg2:"#065F46",bg3:"#047857",bg4:"#059669",
    border:"#065F46",borderHi:"#047857",
    teal:"#34D399",tealDark:"#10B981",tealSoft:"rgba(52,211,153,.12)",tealGlow:"rgba(52,211,153,.06)",
    btnText:"#FFF",
    white:"#ECFDF5",whiteOff:"#D1FAE5",whiteDim:"#6EE7B7",whiteFade:"#34D399",
    green:"#60A5FA",greenS:"rgba(96,165,250,.12)",
    amber:"#FBBF24",amberS:"rgba(251,191,36,.12)",
    red:"#F87171",redS:"rgba(248,113,113,.12)",
    grad:"linear-gradient(135deg,#34D399,#60A5FA)",
  },
  sapphire: {
    id: "sapphire", label: "Sapphire Pro", icon: "💎", preview: ["#0F172A","#38BDF8","#1E293B"],
    bg0:"#0F172A",bg1:"#1E293B",bg2:"#334155",bg3:"#475569",bg4:"#64748B",
    border:"#334155",borderHi:"#475569",
    teal:"#38BDF8",tealDark:"#0EA5E9",tealSoft:"rgba(56,189,248,.12)",tealGlow:"rgba(56,189,248,.06)",
    btnText:"#FFF",
    white:"#F8FAFC",whiteOff:"#CBD5E1",whiteDim:"#94A3B8",whiteFade:"#64748B",
    green:"#10B981",greenS:"rgba(16,185,129,.12)",
    amber:"#F59E0B",amberS:"rgba(245,158,11,.12)",
    red:"#EF4444",redS:"rgba(239,68,68,.12)",
    grad:"linear-gradient(135deg,#38BDF8,#1D4ED8)",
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
    grad:"linear-gradient(135deg,#737373,#E5E5E5)",
  },
};

export function applyTheme(themeId) {
  const th = THEMES[themeId] || THEMES.dark;
  const root = document.documentElement;
  const keys = ["bg0","bg1","bg2","bg3","bg4","border","borderHi","teal","tealDark","tealSoft","tealGlow","btnText","white","whiteOff","whiteDim","whiteFade","green","greenS","amber","amberS","red","redS","grad"];
  keys.forEach(k => root.style.setProperty(`--${k}`, th[k]));
}
