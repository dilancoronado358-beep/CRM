import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { T } from "../../theme";
import { Ico } from "./Ico";
import { SpotlightSearch } from "./Spotlight";
import { ConfirmModal } from "./ConfirmModal";

export { Ico, SpotlightSearch, ConfirmModal };


export const Av = ({ text = "?", color = T.teal, size = 36, fs }) => (
  <div style={{ 
    width: size, height: size, borderRadius: "50%", 
    background: T.bg3, 
    border: `1.5px solid ${T.borderHi}`, 
    color, fontWeight: 800, fontSize: fs || size * .38, 
    display: "flex", alignItems: "center", justifyContent: "center", 
    flexShrink: 0, overflow: "hidden", 
    boxShadow: "var(--shadow-sm)",
    userSelect: "none"
  }}>
    {(text || "?").slice(0, 1).toUpperCase() + ((text || "").split(" ")[1] || text || "").slice(0, 1).toUpperCase()}
  </div>
);

export const Chip = ({ label, color, bg }) => (
  <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 600, color, background: bg || "rgba(15,23,42,0.04)", border: `1px solid ${color}40`, whiteSpace: "nowrap", textTransform: "uppercase", letterSpacing: ".03em" }}>
    {label}
  </span>
);

export const Btn = ({ children, variant = "primario", size = "md", onClick, disabled, style = {}, full, type = "button" }) => {
  const V = {
    primario: { bg: T.teal, color: T.btnText, border: T.teal, shadow: "var(--shadow-sm)" },
    secundario: { bg: T.bg1, color: T.whiteOff, border: T.borderHi, shadow: "var(--shadow-sm)" },
    fantasma: { bg: "transparent", color: T.whiteDim, border: "transparent" },
    peligro: { bg: T.bg1, color: T.red, border: T.red },
    exito: { bg: T.bg1, color: T.green, border: T.green },
    turquesa: { bg: T.bg1, color: T.teal, border: T.teal },
  };
  const S = { sm: { padding: "5px 10px", fontSize: 11.5 }, md: { padding: "7px 14px", fontSize: 12.5 }, lg: { padding: "9px 18px", fontSize: 13 } };
  const v = V[variant] || V.primario; const s = S[size] || S.md;
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      onMouseEnter={e => {
        if (disabled) return;
        e.currentTarget.style.opacity = "0.9";
        e.currentTarget.style.boxShadow = variant === "fantasma" ? "none" : "var(--shadow-sm)";
        if (variant === "fantasma") e.currentTarget.style.background = "rgba(148,163,184,0.12)";
      }}
      onMouseLeave={e => {
        e.currentTarget.style.opacity = disabled ? 0.5 : 1;
        e.currentTarget.style.boxShadow = v.shadow || "none";
        if (variant === "fantasma") e.currentTarget.style.background = "transparent";
      }}
      style={{ background: v.bg, color: v.color, border: `1px solid ${v.border}`, boxShadow: v.shadow, ...s, borderRadius: 5, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? .5 : 1, fontWeight: 600, letterSpacing: "-0.01em", display: "inline-flex", alignItems: "center", gap: 6, transition: "all .15s ease", width: full ? "100%" : undefined, justifyContent: full ? "center" : undefined, ...style }}>
      {children}
    </button>
  );
};

export const Inp = ({ value, onChange, placeholder, type = "text", style = {}, rows, readOnly, defaultValue, ...props }) => {
  const base = { background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 5, color: T.white, fontSize: 13, outline: "none", width: "100%", boxSizing: "border-box", fontFamily: "inherit", transition: "border-color 0.15s ease, box-shadow 0.15s ease" };
  const sharedProps = { 
    value, onChange, placeholder, readOnly, defaultValue, 
    onFocus: (e) => {
      e.target.style.borderColor = T.teal;
      e.target.style.boxShadow = "0 0 0 2px rgba(15, 23, 42, 0.10)"; 
      if (props.onFocus) props.onFocus(e);
    },
    onBlur: (e) => {
      e.target.style.borderColor = T.borderHi;
      e.target.style.boxShadow = "none";
      if (props.onBlur) props.onBlur(e);
    },
    ...props 
  };
  if (rows) return <textarea {...sharedProps} rows={rows} style={{ ...base, padding: "8px 11px", fontSize: 12.5, lineHeight: 1.5, resize: "vertical", ...style }} />;
  return <input type={type} {...sharedProps} style={{ ...base, height: 36, padding: "0 11px", fontSize: 12.5, ...style }} />;
};

// ð¡ï¸ COMPONENTE ANTI-RERENDER: El arma definitiva contra la pérdida de texto.
// Mantiene su propio estado y oculta las actualizaciones externas mientras el usuario escribe.
export const LocalInput = ({ value, onChange, onCommit, type = "text", ...props }) => {
  const [internalVal, setInternalVal] = useState(value || "");
  const [isFocused, setIsFocused] = useState(false);

  // Solo actualizar el estado interno si el prop value cambia
  // Y el usuario NO está escribiendo actualmente
  useEffect(() => {
    if (!isFocused && value !== undefined) {
      setInternalVal(value);
    }
  }, [value, isFocused]);

  const handleChange = (e) => {
    setInternalVal(e.target.value);
    if (onChange) onChange(e);
  };

  const handleBlur = (e) => {
    setIsFocused(false);
    if (onCommit && internalVal !== value) onCommit(internalVal);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && onCommit && internalVal !== value) {
      e.target.blur(); // Trigger blur to save
    }
    if (props.onKeyDown) props.onKeyDown(e);
  };

  return (
    <Inp
      type={type}
      value={internalVal}
      onChange={handleChange}
      onFocus={() => setIsFocused(true)}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      {...props}
    />
  );
};

export const Sel = ({ value, onChange, children, style = {}, innerStyle = {}, placeholder = "Seleccionar...", multiple = false }) => {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const [rect, setRect] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    const clickAfuera = (e) => { 
      if (ref.current && !ref.current.contains(e.target)) {
        const portal = document.getElementById("sel-portal-" + (ref.current?.id || ""));
        if (portal && portal.contains(e.target)) return;
        setOpen(false); 
      }
    };
    const handleScroll = (e) => {
      if (!open) return;
      // No cerrar si el scroll ocurre dentro del propio dropdown portal
      const portalId = "sel-portal-" + (ref.current?.id || "");
      const portal = document.getElementById(portalId);
      if (portal && portal.contains(e.target)) return;
      setOpen(false);
    };

    document.addEventListener("mousedown", clickAfuera);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", clickAfuera);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open]);

  const handleToggle = () => {
    if (!open) {
      const r = ref.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      setOpenUp(spaceBelow < 280); 
      setRect(r);
    }
    setOpen(!open);
  };

  const options = React.Children.toArray(children).filter(Boolean).map(c => ({
    val: c.props.value !== undefined ? c.props.value : c.props.children,
    lab: c.props.children
  }));

  const isSelected = (val) => {
    if (multiple) {
      return Array.isArray(value) ? value.includes(val) : (value === val && val !== "");
    }
    return value === val;
  };

  const currentLabel = () => {
    if (multiple) {
      const selected = options.filter(o => isSelected(o.val) && o.val !== "");
      if (selected.length === 0) return placeholder;
      if (selected.length === 1) return selected[0].lab;
      return `${selected.length} seleccionados`;
    }
    const found = options.find(o => o.val === value);
    return found ? found.lab : placeholder;
  };

  const handleSelect = (val) => {
    if (multiple) {
      let newValue = Array.isArray(value) ? [...value] : (value ? [value] : []);
      if (newValue.includes(val)) {
        newValue = newValue.filter(v => v !== val);
      } else {
        newValue.push(val);
      }
      onChange({ target: { value: newValue } });
    } else {
      onChange({ target: { value: val } });
      setOpen(false);
    }
  };

  const txtColor = style.color || innerStyle.color || T.white;
  const { border: _b, borderRadius: _br, background: _bg, padding: _p, height: _h, fontWeight: _fw, fontSize: _fs, ...outerStyle } = style;

  return (
    <div ref={ref} id={"sel-" + (value || "").toString().slice(0,8)} style={{ position: "relative", width: "100%", ...outerStyle }}>
      <div onClick={handleToggle}
        style={{ 
          background: style.background || innerStyle.background || T.bg1, 
          border: innerStyle.border || (open ? `1px solid ${T.teal}` : (style.border || `1px solid ${T.borderHi}`)),
          borderRadius: style.borderRadius || innerStyle.borderRadius || 5, 
          padding: "0 11px", 
          display: "flex", 
          justifyContent: "space-between", 
          alignItems: "center", 
          cursor: "pointer", 
          transition: "border-color .15s, background .15s",
          height: style.height || innerStyle.height || 36,
          boxSizing: "border-box",
          ...innerStyle,
        }}
        onMouseEnter={e => {
          if (!open) e.currentTarget.style.borderColor = T.teal;
        }}
        onMouseLeave={e => {
          if (!open) e.currentTarget.style.borderColor = T.borderHi;
        }}
      >
        <span style={{ fontSize: style.fontSize || 12.5, color: txtColor, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, marginRight: 8 }}>
          {currentLabel()}
        </span>
        <Ico k="chevron-down" size={12} style={{ 
          transform: open ? (openUp ? "rotate(0deg)" : "rotate(180deg)") : (openUp ? "rotate(180deg)" : "none"), 
          transition: "transform .18s ease", 
          color: open ? T.white : T.whiteDim, 
          flexShrink: 0 
        }} />
      </div>
      {open && rect && createPortal(
        <div 
          id={"sel-portal-" + (ref.current?.id || "")}
          style={{ 
            position: "fixed", 
            zIndex: 100000, 
            left: rect.left, 
            width: rect.width,
            [openUp ? "bottom" : "top"]: openUp ? (window.innerHeight - rect.top + 4) : (rect.bottom + 4),
            background: T.bg1, 
            border: `1px solid ${T.borderHi}`, 
            borderRadius: 8, 
            boxShadow: "0 10px 28px rgba(0,0,0,0.12)", 
            padding: 4, 
            maxHeight: 240, 
            overflowY: "auto"
          }}>
          {options.map(o => {
            const sel = isSelected(o.val);
            return (
              <div key={o.val} onClick={() => handleSelect(o.val)}
                style={{ 
                  padding: "7px 10px", 
                  borderRadius: 5, 
                  fontSize: 12.5, 
                  color: sel ? T.white : T.whiteOff, 
                  background: sel ? T.bg2 : "transparent", 
                  cursor: "pointer", 
                  transition: "background .12s", 
                  fontWeight: sel ? 600 : 400, 
                  display: "flex", 
                  alignItems: "center", 
                  justifyContent: "space-between",
                  marginBottom: 1
                }}
                onMouseEnter={e => { e.currentTarget.style.background = T.bg2; }}
                onMouseLeave={e => { e.currentTarget.style.background = sel ? T.bg2 : "transparent"; }}
              >
                <span>{o.lab}</span>
                {sel && <Ico k="check" size={12} style={{ color: T.white }} />}
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
};




export const Lbl = ({ children }) => <label style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", display: "block", marginBottom: 5 }}>{children}</label>;

export const Campo = ({ label, children, col = 1, style = {} }) => (
  <div style={{ gridColumn: `span ${col}`, ...style }}>
    <Lbl>{label}</Lbl>
    {children}
  </div>
);

export const Modal = ({ open, onClose, title, children, width = 640, zIndex = 90000 }) => {
  if (!open) return null;
  const widthCss = typeof width === "number" ? `${width}px` : width;
  return createPortal(
    <div className="crm-modal-backdrop" onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.56)", backdropFilter: "blur(4px)", zIndex, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, animation: "fadeIn .2s" }}>
      <div className="crm-modal-box" onClick={e => e.stopPropagation()} style={{ background: T.bg1, border: `1px solid ${T.borderHi}`, borderTop: `3px solid ${T.teal}`, borderRadius: 8, width: "100%", maxWidth: `min(${widthCss}, 96vw)`, maxHeight: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 20px 50px rgba(15, 23, 42, 0.22)", overflow: "hidden", animation: "slideIn .18s ease-out" }}>
        <div className="crm-modal-header" style={{ padding: "14px 22px", background: T.bg0, borderBottom: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexShrink: 0 }}>
          <span style={{ fontWeight: 700, fontSize: 14.5, color: T.white, letterSpacing: "-.015em", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
          <button onClick={onClose} aria-label="Cerrar" style={{ background: "transparent", border: `1px solid ${T.border}`, color: T.whiteDim, cursor: "pointer", padding: 5, borderRadius: 5, display: "flex", flexShrink: 0, transition: "all .15s" }} onMouseEnter={e => { e.currentTarget.style.background = T.bg2; e.currentTarget.style.color = T.white; }} onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.whiteDim; }}><Ico k="x" size={15} /></button>
        </div>
        <div className="crm-modal-body" style={{ padding: "20px 22px", overflowY: "auto", flex: 1 }}>{children}</div>
      </div>
    </div>,
    document.body
  );
};

export const SidePanel = ({ open, onClose, title, children, width = "75%" }) => {
  const [shouldRender, setShouldRender] = useState(open);

  useEffect(() => {
    if (open) setShouldRender(true);
  }, [open]);

  const handleAnimationEnd = () => { if (!open) setShouldRender(false); };

  if (!shouldRender) return null;

  return createPortal(
    <div 
        onClick={onClose} 
        style={{ 
            position: "fixed", inset: 0, zIndex: 90000, 
            background: open ? "rgba(11, 15, 25, 0.5)" : "transparent", 
            backdropFilter: open ? "blur(12px)" : "none",
            transition: "background .3s ease, backdrop-filter .3s ease",
            pointerEvents: open ? "all" : "none"
        }}
    >
      <div 
        onClick={e => e.stopPropagation()} 
        onAnimationEnd={handleAnimationEnd}
        style={{ 
            position: "absolute", top: 0, right: 0, height: "100%", 
            width: `min(${width}, 100vw)`, 
            background: T.bg1, 
            borderLeft: `1px solid ${T.border}`, 
            boxShadow: "-12px 0 36px rgba(15,23,42,0.14)",
            display: "flex", flexDirection: "column",
            animation: `${open ? "slideFromRight" : "slideToRight"} .3s cubic-bezier(0.16, 1, 0.3, 1) forwards`
        }}
      >
        <div style={{ 
            padding: "14px 20px", 
            background: T.bg1, 
            borderBottom: `1px solid ${T.border}`, 
            display: "flex", justifyContent: "space-between", alignItems: "center", 
            flexShrink: 0,
            zIndex: 10
        }}>
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 500, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 2 }}>Pipeline Principal / Detalle</div>
            <span style={{ fontWeight: 600, fontSize: 16, color: T.white, letterSpacing: "-.015em" }}>{title}</span>
          </div>
          <button onClick={onClose} style={{ 
            background: "transparent", border: `1px solid ${T.border}`, color: T.whiteDim, 
            cursor: "pointer", padding: 6, borderRadius: 6, display: "flex", 
            transition: "all .15s"
          }} onMouseEnter={e => { e.currentTarget.style.background = T.bg2; e.currentTarget.style.color = T.white; }} 
          onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.whiteDim; }}>
            <Ico k="x" size={16} />
          </button>
        </div>
        <div className="custom-scrollbar" style={{ flex: 1, overflowY: "auto", padding: 0, background: T.bg0 }}>
          {children}
        </div>
        <style dangerouslySetInnerHTML={{ __html: `
          @keyframes slideFromRight { from { transform: translateX(100%); } to { transform: translateX(0); } }
          @keyframes slideToRight { from { transform: translateX(0); } to { transform: translateX(100%); } }
          .custom-scrollbar::-webkit-scrollbar { width: 5px; }
          .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
          .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 10px; }
          .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: ${T.teal}30; }
        ` }} />
      </div>
    </div>,
    document.body
  );
};

export const Tarjeta = ({ children, style = {}, onClick, brillo, className = "" }) => (
  <div onClick={onClick}
    className={`crm-card ${className}`.trim()}
    onMouseEnter={e => { 
      if (!onClick) return;
      e.currentTarget.style.boxShadow = "var(--shadow-md)"; 
      e.currentTarget.style.borderColor = T.borderHi; 
    }}
    onMouseLeave={e => { 
      if (!onClick) return;
      e.currentTarget.style.boxShadow = "var(--shadow-sm)"; 
      e.currentTarget.style.borderColor = T.border; 
    }}
    style={{ 
      background: T.bg1, 
      border: `1px solid ${T.border}`, 
      borderRadius: 10, 
      boxShadow: "var(--shadow-sm)", 
      ...style, 
      cursor: onClick ? "pointer" : undefined, 
      transition: "border-color 0.15s ease, box-shadow 0.15s ease", 
      position: "relative" 
    }}>
    {children}
  </div>
);

export const KPI = ({ label, value, sub, color = T.teal, icon, style = {} }) => (
  <Tarjeta style={{ padding: "14px 16px", flex: 1, minWidth: 138, ...style }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", position: "relative", zIndex: 1, gap: 8 }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 6, lineHeight: 1.2 }}>{label}</div>
        <div style={{ fontSize: "clamp(17px, 1.6vw, 20px)", fontWeight: 700, color: T.white, lineHeight: 1.15, marginBottom: 4, letterSpacing: "-.02em", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={value}>{value}</div>
        {sub && <div style={{ fontSize: 11.5, color: color, fontWeight: 600, lineHeight: 1.2 }} title={sub}>{sub}</div>}
      </div>
      {icon && (
        <div style={{ width: 30, height: 30, borderRadius: 6, background: T.bg2, border: `1px solid ${T.border}`, color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Ico k={icon} size={15} />
        </div>
      )}
    </div>
  </Tarjeta>
);

export const CabeceraTabla = ({ cols }) => (
  <thead>
    <tr>
      {cols.map((c, i) => <th key={i} style={{ padding: "9px 12px", textAlign: "left", fontSize: 10.5, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", borderBottom: `1px solid ${T.border}`, whiteSpace: "nowrap", background: T.bg2 }}>{c}</th>)}
    </tr>
  </thead>
);

export const FilaTabla = ({ children, onClick }) => (
  <tr onClick={onClick} style={{ cursor: onClick ? "pointer" : undefined, transition: "all .2s cubic-bezier(0.4, 0, 0.2, 1)", position: "relative" }}
    onMouseEnter={e => { 
      if (onClick) {
        e.currentTarget.style.background = T.bg2;
        e.currentTarget.style.boxShadow = "inset 4px 0 0 " + T.teal;
      } 
    }}
    onMouseLeave={e => { 
      e.currentTarget.style.background = ""; 
      e.currentTarget.style.boxShadow = "none";
    }}>
    {children}
  </tr>
);

export const Celda = ({ children, style = {} }) => (
  <td style={{ padding: "9px 12px", borderBottom: `1px solid ${T.border}`, fontSize: 12.5, color: T.whiteOff, ...style }}>{children}</td>
);

export const Barra = ({ value, color = T.teal, h = 5 }) => (
  <div style={{ background: T.bg3, borderRadius: 99, height: h, overflow: "hidden", width: "100%" }}>
    <div style={{ background: color, height: "100%", width: `${Math.min(100, Math.max(0, value))}%`, borderRadius: 99 }} />
  </div>
);

export const AnilloScore = ({ score, size = 40 }) => {
  const color = score >= 80 ? T.green : score >= 50 ? T.amber : T.red;
  const r = (size / 2) - 4; const c = 2 * Math.PI * r; const d = (score / 100) * c;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={T.bg3} strokeWidth={3} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={3} strokeDasharray={`${d} ${c - d}`} strokeLinecap="round" />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 800, color }}>{score}</div>
    </div>
  );
};

export const SelColor = ({ value, onChange }) => {
  const pal = [T.teal, "#60A5FA", "#A78BFA", "#F472B6", T.green, T.amber, "#FB923C", "#F87171", "#34D399", "#38BDF8"];
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {pal.map(c => <div key={c} onClick={() => onChange(c)} style={{ width: 26, height: 26, borderRadius: "50%", background: c, cursor: "pointer", border: value === c ? `2.5px solid ${T.bg1}` : "2.5px solid transparent", boxShadow: value === c ? `0 0 0 2px ${c}` : undefined, transition: "transform .1s" }} onMouseEnter={e => e.currentTarget.style.transform = "scale(1.1)"} onMouseLeave={e => e.currentTarget.style.transform = "scale(1)"} />)}
    </div>
  );
};

export const BuscadorBar = ({ value, onChange, placeholder = "Buscar..." }) => (
  <div style={{ position: "relative", flex: 1 }}>
    <div style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }}><Ico k="search" size={15} /></div>
    <Inp value={value} onChange={onChange} placeholder={placeholder} style={{ paddingLeft: 34, background: T.bg1, boxShadow: "0 1px 2px rgba(0,0,0,0.05)" }} />
  </div>
);

export const Vacio = ({ text = "Sin datos" }) => (
  <div style={{ padding: "32px 20px", textAlign: "center", color: T.whiteDim, fontSize: 12.5, fontWeight: 500, background: T.bg0, borderRadius: 8, border: `1px solid ${T.border}` }}>{text}</div>
);

export const EncabezadoSeccion = ({ title, sub, actions }) => (
  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18, paddingBottom: 14, borderBottom: `1px solid ${T.border}`, gap: 12, flexWrap: "wrap" }}>
    <div>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: T.white, letterSpacing: "-.02em" }}>{title}</h2>
      {sub && <p style={{ margin: "2px 0 0", fontSize: 12, color: T.whiteDim }}>{sub}</p>}
    </div>
    {actions && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{actions}</div>}
  </div>
);

export const ControlSegmentado = ({ options, value, onChange }) => (
  <div className="crm-no-scrollbar" style={{ display: "flex", background: T.bg3, borderRadius: 8, padding: 3, gap: 2, maxWidth: "100%", overflowX: "auto" }}>
    {options.map(o => (
      <button key={o.value} onClick={() => onChange(o.value)}
        style={{ background: value === o.value ? T.bg1 : "transparent", color: value === o.value ? T.white : T.whiteDim, border: "none", boxShadow: value === o.value ? "0 1px 2px rgba(0,0,0,0.05)" : "none", borderRadius: 6, padding: "6px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 5, fontFamily: "inherit", transition: "all .15s", whiteSpace: "nowrap", flexShrink: 0 }}>
        {o.icon && <Ico k={o.icon} size={14} style={{ color: value === o.value ? T.teal : "inherit" }} />}{o.label}
      </button>
    ))}
  </div>
);

export const IndSupa = ({ estado, pendingCount = 0, onSync }) => {
  const effectiveState = estado === "sincronizando"
    ? "sincronizando"
    : estado === "offline"
      ? "offline"
      : (pendingCount > 0 ? "pendiente" : estado);

  const cfg = {
    conectando: { color: T.amber, bg: T.amberS, spin: true, tip: "Conectando..." },
    conectado: { color: T.green, bg: T.greenS, spin: false, tip: "En línea" },
    offline: {
      color: T.amber,
      bg: T.amberS,
      spin: false,
      tip: pendingCount > 0
        ? `Sin conexión · ${pendingCount} ${pendingCount === 1 ? "cambio pendiente" : "cambios pendientes"} (se subirán al reconectar)`
        : "Sin conexión · Los cambios se guardarán localmente"
    },
    sincronizando: {
      color: T.green,
      bg: T.greenS,
      spin: true,
      tip: pendingCount > 0
        ? `Sincronizando ${pendingCount} ${pendingCount === 1 ? "cambio" : "cambios"}...`
        : "Sincronizando..."
    },
    pendiente: {
      color: T.amber,
      bg: T.amberS,
      spin: false,
      tip: `${pendingCount} ${pendingCount === 1 ? "cambio pendiente" : "cambios pendientes"} · Clic para sincronizar ahora`
    },
    error: { color: T.red, bg: T.redS, spin: false, tip: "Sin conexión" },
    local: { color: T.whiteDim, bg: T.bg2, spin: false, tip: "Modo local" },
  };
  const c = cfg[effectiveState] || cfg.local;
  const clickable = Boolean(onSync && effectiveState !== "offline" && effectiveState !== "sincronizando");
  return (
    <button
      type="button"
      onClick={clickable ? onSync : undefined}
      title={c.tip}
      aria-label={c.tip}
      style={{
        position: "relative",
        width: 32,
        height: 32,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: c.bg,
        border: `1px solid ${T.border}`,
        borderRadius: 6,
        color: c.color,
        cursor: clickable ? "pointer" : "default",
        padding: 0,
        flexShrink: 0,
        transition: "all .15s ease"
      }}
    >
      <Ico
        k="refresh"
        size={14}
        style={c.spin ? { animation: "spin 1s linear infinite" } : undefined}
      />
      {pendingCount > 0 ? (
        <span style={{
          position: "absolute",
          top: -4,
          right: -4,
          minWidth: 15,
          height: 15,
          padding: "0 3px",
          borderRadius: 99,
          background: c.color,
          color: "#FFFFFF",
          fontSize: 9,
          fontWeight: 800,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          border: `1.5px solid ${T.bg1}`,
          fontVariantNumeric: "tabular-nums"
        }}>
          {pendingCount > 99 ? "99+" : pendingCount}
        </span>
      ) : effectiveState === "offline" ? (
        <span style={{
          position: "absolute",
          top: -2,
          right: -2,
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: c.color,
          border: `1.5px solid ${T.bg1}`
        }} />
      ) : null}
    </button>
  );
};

export const MenuDatos = ({ onImport, onExport }) => {
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const clickAfuera = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("click", clickAfuera);
    return () => document.removeEventListener("click", clickAfuera);
  }, []);
  const toggleMenu = () => {
    if (!open && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      const menuW = 180;
      const wouldClipLeft = rect.right - menuW < 12;
      const fitsRight = rect.left + menuW <= window.innerWidth - 12;
      setAlignLeft(wouldClipLeft || (rect.left < 160 && fitsRight));
    }
    setOpen(prev => !prev);
  };
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <Btn variant="secundario" onClick={toggleMenu}>
        <Ico k="database" size={14} /> Datos <Ico k="chevron-down" size={12} style={{ opacity: 0.5, transform: open ? "rotate(180deg)" : "none", transition: "all 0.3s" }} />
      </Btn>
      {open && (
        <div style={{ position: "absolute", top: "calc(100% + 6px)", ...(alignLeft ? { left: 0 } : { right: 0 }), maxWidth: "calc(100vw - 24px)", background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8, zIndex: 10000, boxShadow: "var(--shadow-lg)", padding: 4, minWidth: 176, animation: "slideIn .15s forwards" }}>
          <div onClick={() => { onImport(); setOpen(false); }}
            style={{ padding: "8px 10px", borderRadius: 6, fontSize: 12.5, color: T.whiteOff, cursor: "pointer", display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}
            onMouseEnter={e => e.currentTarget.style.background = T.bg2}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
            <Ico k="upload" size={14} style={{ color: T.whiteDim, flexShrink: 0 }} /> Importar Datos
          </div>
          <div onClick={() => { onExport(); setOpen(false); }}
            style={{ padding: "8px 10px", borderRadius: 6, fontSize: 12.5, color: T.whiteOff, cursor: "pointer", display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}
            onMouseEnter={e => e.currentTarget.style.background = T.bg2}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
            <Ico k="download" size={14} style={{ color: T.whiteDim, flexShrink: 0 }} /> Exportar a Excel
          </div>
        </div>
      )}
    </div>
  );
};

export const MenuVistas = ({ value, onChange, canConfigure = true }) => {
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(true);
  const ref = useRef(null);
  useEffect(() => {
    const cl = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("click", cl);
    return () => document.removeEventListener("click", cl);
  }, []);

  const options = [
    { value: "kanban", label: "Vista Kanban", icon: "board" },
    { value: "lista", label: "Vista de Lista", icon: "list" },
    ...(canConfigure ? [{ value: "configurar", label: "Configurar Pipeline", icon: "cog" }] : [])
  ];

  const toggleMenu = () => {
    if (!open && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      const menuW = 204;
      const wouldClipLeft = rect.right - menuW < 12;
      const fitsRight = rect.left + menuW <= window.innerWidth - 12;
      setAlignLeft(wouldClipLeft || (rect.left < 180 && fitsRight));
    }
    setOpen(prev => !prev);
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <Btn variant="secundario" onClick={toggleMenu} style={{ minWidth: 116, justifyContent: "space-between", borderRadius: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <Ico k="board" size={13} style={{ color: T.whiteDim }} />
          <span>Vistas</span>
        </div>
        <Ico k="chevron-down" size={11} style={{ opacity: 0.6, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.2s" }} />
      </Btn>
      {open && (
        <div style={{ position: "absolute", top: "calc(100% + 6px)", ...(alignLeft ? { left: 0 } : { right: 0 }), maxWidth: "calc(100vw - 24px)", background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8, zIndex: 10000, boxShadow: "var(--shadow-lg)", padding: 4, minWidth: 200, animation: "slideIn .15s forwards" }}>
          {options.map(o => (
            <div key={o.value} onClick={() => { onChange(o.value); setOpen(false); }}
              style={{ 
                padding: "9px 11px", borderRadius: 6, fontSize: 12.5, 
                color: value === o.value ? T.white : T.whiteOff, 
                background: value === o.value ? T.bg2 : "transparent",
                cursor: "pointer", display: "flex", alignItems: "center", gap: 8,
                fontWeight: value === o.value ? 600 : 500,
                transition: "background 0.15s",
                whiteSpace: "nowrap"
              }}
              onMouseEnter={e => e.currentTarget.style.background = T.bg2}
              onMouseLeave={e => e.currentTarget.style.background = value === o.value ? T.bg2 : "transparent"}>
              <Ico k={o.icon} size={13} style={{ color: value === o.value ? T.white : T.whiteDim, flexShrink: 0 }} /> 
              <span>{o.label}</span>
              {value === o.value && <Ico k="check_plain" size={12} style={{ marginLeft: "auto", color: T.white, flexShrink: 0 }} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
