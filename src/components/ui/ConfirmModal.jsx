import React from 'react';
import { Modal, Ico } from './index';
import { T } from '../../theme';

export const ConfirmModal = ({
  open,
  onClose,
  onConfirm,
  title = "Confirmar acción",
  description = "¿Estás seguro de que deseas continuar?",
  confirmText = "Confirmar",
  cancelText = "Cancelar",
  variant = "primary",
  extraContent = null
}) => {
  const isDanger = variant === "danger";

  return (
    <Modal open={open} onClose={onClose} title={title} width={440} zIndex={97000}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{
            width: 36,
            height: 36,
            borderRadius: 8,
            background: isDanger ? '#FEF2F2' : T.bg0,
            border: `1px solid ${isDanger ? '#FECACA' : T.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            color: isDanger ? '#DC2626' : T.white
          }}>
            <Ico k={isDanger ? "trash" : "lock"} size={17} />
          </div>
          <p style={{ margin: '2px 0 0', fontSize: 13.5, color: T.whiteOff, lineHeight: 1.55 }}>
            {description}
          </p>
        </div>

        {extraContent && (
          <div style={{ width: '100%', textAlign: 'left' }}>
            {extraContent}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 12, borderTop: `1px solid ${T.border}` }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 34,
              padding: '0 14px',
              borderRadius: 6,
              border: `1px solid ${T.border}`,
              background: T.bg0,
              color: T.white,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit'
            }}
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={() => {
              const fn = onConfirm;
              onClose?.();
              if (fn) fn();
            }}
            style={{
              height: 34,
              padding: '0 16px',
              borderRadius: 6,
              border: 'none',
              background: isDanger ? '#DC2626' : T.teal,
              color: isDanger ? '#FFFFFF' : T.btnText,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit'
            }}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </Modal>
  );
};
