import React, { useState } from 'react';
import { useSupaState, sb } from "../hooks/useSupaState";
import { Ico } from '../components/ui';

export const Login = ({ forceView, db: propDb, setDb: propSetDb, recargar: propRecargar }) => {
  const supaState = useSupaState();
  const { setIsRecoveryMode } = supaState;
  const [view, setView] = useState(forceView || 'login'); // 'login' | 'register' | 'recovery' | 'new-password'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [keepLoggedIn, setKeepLoggedIn] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Sincronizar vista si cambia la prop (ej: al detectar hash de recuperación)
  React.useEffect(() => {
    if (forceView) setView(forceView);

    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace("#", "?"));
    const errCode = params.get("error_code") || hashParams.get("error_code");

    if (errCode === "otp_expired") {
      setError("Su enlace para restablecer la contraseña ha expirado. Por favor, solicite uno nuevo.");
      setView("recovery");
    } else if (errCode) {
      setError("Hubo un problema con el enlace de recuperación. Inténtelo de nuevo.");
      setView("recovery");
    }
  }, [forceView]);

  const handleLogin = async (e) => {
    if (e) e.preventDefault();
    setCargando(true);
    setError('');
    setSuccess('');

    const emailLower = email.toLowerCase().trim();

    let supaError = null;
    try {
      const { error } = await sb.auth.signInWithPassword({ email: emailLower, password });
      supaError = error;
    } catch (err) {
      supaError = err;
    }

    if (!supaError) {
      sessionStorage.setItem("just_logged_in", "true");
      if (keepLoggedIn) {
        localStorage.setItem("keep_logged_in", "true");
      } else {
        localStorage.removeItem("keep_logged_in");
      }
      return;
    }

    console.error("Login failed:", supaError);
    setError(supaError?.message || "Credenciales incorrectas o error de red.");
    setCargando(false);
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setCargando(true);
    setError('');
    setSuccess('');

    const emailLower = email.toLowerCase().trim();
    try {
      const { error } = await sb.auth.signUp({
        email: emailLower,
        password,
        options: { emailRedirectTo: window.location.origin + window.location.pathname }
      });
      if (error) {
        setError(error.message || 'No se pudo crear la cuenta.');
      } else {
        setSuccess('¡Cuenta creada! Revisa tu correo para confirmar tu acceso.');
      }
    } catch (err) {
      setError(err?.message || 'Error al registrar la cuenta.');
    }
    setCargando(false);
  };

  const handleOAuth = async (provider) => {
    setError('');
    setSuccess('');
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider,
        options: { redirectTo: window.location.origin + window.location.pathname }
      });
      if (error) {
        setError(`No se pudo iniciar sesión con ${provider}: ${error.message}`);
      }
    } catch (err) {
      setError(err?.message || 'Error al iniciar sesión con proveedor externo.');
    }
  };

  const handleRecovery = async (e) => {
    e.preventDefault();
    setCargando(true);
    setError('');
    setSuccess('');

    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname,
    });

    if (error) {
      setError('Error al enviar el correo: ' + error.message);
    } else {
      setSuccess('¡Correo enviado! Revisa tu bandeja de entrada para restablecer tu contraseña.');
    }
    setCargando(false);
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    setCargando(true);
    setError('');
    setSuccess('');

    const { data: { session } } = await sb.auth.getSession();

    if (!session) {
      setError('No hay una sesión activa de recuperación. Por favor, vuelva a usar el enlace de su correo.');
      setCargando(false);
      return;
    }

    const { error } = await sb.auth.updateUser({ password: newPassword });

    if (error) {
      setError('No se pudo actualizar: ' + error.message);
    } else {
      setSuccess('¡Contraseña actualizada con éxito! Ya puedes entrar.');
      await sb.auth.signOut();
      if (setIsRecoveryMode) setIsRecoveryMode(false);
      setTimeout(() => {
        window.location.hash = "";
        window.location.search = "";
        setView('login');
      }, 2000);
    }
    setCargando(false);
  };

  const switchView = (next) => {
    setView(next);
    setError('');
    setSuccess('');
  };

  const leftTitle =
    view === 'login' ? 'LOGIN' :
    view === 'register' ? 'REGISTRO' :
    view === 'recovery' ? 'RECUPERAR' :
    'CLAVE';

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '100vh',
      width: '100vw',
      background: 'radial-gradient(circle at 20% 20%, #1b2840 0%, #0d1422 55%, #070a12 100%)',
      padding: '24px',
      boxSizing: 'border-box',
      fontFamily: 'Inter, system-ui, -apple-system, sans-serif'
    }}>
      <style>{`
        html, body {
          background: #070a12 !important;
          margin: 0;
        }
        @keyframes fadeInCard {
          from { opacity: 0; transform: translateY(14px) scale(0.99); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .ensing-login-card {
          animation: fadeInCard 0.55s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .ensing-line-input {
          width: 100%;
          padding: 10px 0;
          background: transparent;
          border: none;
          border-bottom: 1px solid rgba(255, 255, 255, 0.32);
          color: #FFFFFF;
          font-size: 15px;
          font-family: inherit;
          outline: none;
          transition: border-color 0.2s ease;
          box-sizing: border-box;
        }
        .ensing-line-input::placeholder {
          color: rgba(255, 255, 255, 0.42);
        }
        .ensing-line-input:focus {
          border-bottom-color: #06B6D4;
        }
        .ensing-line-input:-webkit-autofill,
        .ensing-line-input:-webkit-autofill:hover,
        .ensing-line-input:-webkit-autofill:focus {
          -webkit-text-fill-color: #FFFFFF !important;
          -webkit-box-shadow: 0 0 0px 1000px transparent inset !important;
          transition: background-color 5000s ease-in-out 0s;
        }
        .ensing-social-btn {
          width: 48px;
          height: 48px;
          border-radius: 50%;
          background: #000000;
          border: 1px solid rgba(255, 255, 255, 0.08);
          color: #FFFFFF;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: transform 0.2s ease, background 0.2s ease, border-color 0.2s ease;
        }
        .ensing-social-btn:hover {
          transform: translateY(-2px);
          background: #111827;
          border-color: rgba(6, 182, 212, 0.6);
        }
        .ensing-pill-btn {
          width: 100%;
          padding: 14px 24px;
          border-radius: 999px;
          background: #000000;
          border: 1px solid rgba(255, 255, 255, 0.08);
          color: #FFFFFF;
          font-size: 16px;
          font-weight: 700;
          letter-spacing: 0.01em;
          cursor: pointer;
          transition: all 0.2s ease;
          box-shadow: 0 10px 25px rgba(0, 0, 0, 0.35);
        }
        .ensing-pill-btn:hover:not(:disabled) {
          background: #0c1220;
          border-color: rgba(6, 182, 212, 0.55);
          transform: translateY(-1px);
          box-shadow: 0 14px 28px rgba(0, 0, 0, 0.45);
        }
        .ensing-pill-btn:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }
        .ensing-link-btn {
          background: none;
          border: none;
          color: rgba(255, 255, 255, 0.72);
          font-size: 14px;
          cursor: pointer;
          padding: 4px 8px;
          transition: color 0.2s ease;
          font-family: inherit;
        }
        .ensing-link-btn:hover {
          color: #FFFFFF;
          text-decoration: underline;
        }
        @media (max-width: 760px) {
          .ensing-login-card {
            flex-direction: column !important;
            max-width: 440px !important;
            min-height: auto !important;
          }
          .ensing-main-grid {
            flex-direction: column !important;
            padding: 32px 24px !important;
            gap: 28px !important;
          }
          .ensing-left-rail {
            width: 100% !important;
            flex-direction: row !important;
            justify-content: space-between !important;
            align-items: center !important;
          }
          .ensing-social-stack {
            flex-direction: row !important;
            gap: 12px !important;
            margin-top: 0 !important;
          }
          .ensing-right-bar {
            width: 100% !important;
            padding: 28px 24px !important;
            flex-direction: row !important;
            justify-content: space-between !important;
            align-items: center !important;
            gap: 16px !important;
          }
        }
      `}</style>

      <div
        className="ensing-login-card"
        style={{
          display: 'flex',
          width: '100%',
          maxWidth: 880,
          minHeight: 540,
          borderRadius: 10,
          overflow: 'hidden',
          boxShadow: '0 30px 70px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.08)',
          position: 'relative',
          background: '#162135'
        }}
      >
        {/* PANEL PRINCIPAL CON FONDO ATMOSFÉRICO */}
        <div
          className="ensing-main-grid"
          style={{
            flex: 1,
            position: 'relative',
            display: 'flex',
            padding: '44px 52px 40px 44px',
            gap: 44,
            backgroundImage: 'linear-gradient(180deg, rgba(35, 48, 74, 0.72) 0%, rgba(16, 27, 48, 0.86) 100%), url("/brand/login-bg.jpg")',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            boxSizing: 'border-box'
          }}
        >
          {/* COLUMNA IZQUIERDA: TÍTULO + ACCESO SOCIAL */}
          <div
            className="ensing-left-rail"
            style={{
              width: 112,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              flexShrink: 0
            }}
          >
            <div style={{
              alignSelf: 'flex-start',
              color: '#FFFFFF',
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: '0.07em',
              textTransform: 'uppercase'
            }}>
              {leftTitle}
            </div>

            <div
              className="ensing-social-stack"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 14,
                marginTop: 'auto',
                marginBottom: 'auto',
                paddingTop: 24
              }}
            >
              <span style={{ color: 'rgba(255, 255, 255, 0.65)', fontSize: 13 }}>con</span>

              <button
                type="button"
                className="ensing-social-btn"
                title="Continuar con Facebook"
                onClick={() => handleOAuth('facebook')}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
                </svg>
              </button>

              <span style={{ color: 'rgba(255, 255, 255, 0.65)', fontSize: 13 }}>o</span>

              <button
                type="button"
                className="ensing-social-btn"
                title="Continuar con Google"
                onClick={() => handleOAuth('google')}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.93 2.29-1.98 2.99v2.48h3.2c1.87-1.72 2.95-4.26 2.95-7.28 0-.69-.06-1.36-.26-1.11zM12.17 22c2.67 0 4.91-.88 6.55-2.39l-3.2-2.48c-.89.6-2.02.95-3.35.95-2.58 0-4.76-1.74-5.54-4.08H3.33v2.56C4.96 19.79 8.3 22 12.17 22zM6.63 14c-.2-.6-.31-1.24-.31-1.9s.11-1.3.31-1.9V7.64H3.33C2.66 8.97 2.28 10.48 2.28 12.1s.38 3.13 1.05 4.46L6.63 14zm5.54-8.08c1.45 0 2.75.5 3.78 1.48l2.83-2.83C17.07 2.98 14.84 2.1 12.17 2.1 8.3 2.1 4.96 4.31 3.33 7.64l3.3 2.56c.78-2.34 2.96-4.28 5.54-4.28z" />
                </svg>
              </button>
            </div>
          </div>

          {/* COLUMNA CENTRAL: FORMULARIO */}
          <div style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            maxWidth: 400
          }}>
            {error && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.18)',
                border: '1px solid rgba(248, 113, 113, 0.4)',
                color: '#FECACA',
                padding: '11px 14px',
                borderRadius: 10,
                marginBottom: 22,
                fontSize: 13,
                fontWeight: 500,
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}>
                <Ico k="x" size={16} /> <span>{error}</span>
              </div>
            )}

            {success && (
              <div style={{
                background: 'rgba(34, 197, 94, 0.18)',
                border: '1px solid rgba(74, 222, 128, 0.4)',
                color: '#BBF7D0',
                padding: '11px 14px',
                borderRadius: 10,
                marginBottom: 22,
                fontSize: 13,
                fontWeight: 500,
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}>
                <Ico k="check" size={16} /> <span>{success}</span>
              </div>
            )}

            {view === 'login' ? (
              <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
                <div>
                  <label style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 600, color: '#E2E8F0' }}>
                    Correo electrónico
                  </label>
                  <input
                    className="ensing-line-input"
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="nombre@ejemplo.com"
                  />
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 600, color: '#E2E8F0' }}>
                    Contraseña
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      className="ensing-line-input"
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="Ingresa tu contraseña"
                      style={{ paddingRight: 36 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        color: 'rgba(255, 255, 255, 0.55)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        padding: 4
                      }}
                    >
                      <Ico k={showPassword ? "eyeOff" : "eye"} size={18} />
                    </button>
                  </div>
                </div>

                <label
                  onClick={() => setKeepLoggedIn(!keepLoggedIn)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 10,
                    cursor: 'pointer',
                    userSelect: 'none',
                    color: 'rgba(255, 255, 255, 0.78)',
                    fontSize: 14,
                    marginTop: -6
                  }}
                >
                  <span style={{
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    background: keepLoggedIn ? '#06B6D4' : 'rgba(255, 255, 255, 0.45)',
                    boxShadow: keepLoggedIn ? '0 0 0 3px rgba(6, 182, 212, 0.25)' : 'none',
                    transition: 'all 0.2s ease',
                    display: 'inline-block',
                    flexShrink: 0
                  }} />
                  Mantener sesión iniciada
                </label>

                <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
                  <button type="submit" disabled={cargando} className="ensing-pill-btn">
                    {cargando ? 'Accediendo...' : 'Iniciar sesión'}
                  </button>

                  <button
                    type="button"
                    className="ensing-link-btn"
                    onClick={() => switchView('recovery')}
                  >
                    ¿Olvidaste tu contraseña?
                  </button>
                </div>
              </form>
            ) : view === 'register' ? (
              <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
                <div>
                  <label style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 600, color: '#E2E8F0' }}>
                    Correo electrónico
                  </label>
                  <input
                    className="ensing-line-input"
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="nombre@ejemplo.com"
                  />
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 600, color: '#E2E8F0' }}>
                    Contraseña
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      className="ensing-line-input"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      style={{ paddingRight: 36 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        color: 'rgba(255, 255, 255, 0.55)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        padding: 4
                      }}
                    >
                      <Ico k={showPassword ? "eyeOff" : "eye"} size={18} />
                    </button>
                  </div>
                </div>

                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
                  <button type="submit" disabled={cargando} className="ensing-pill-btn">
                    {cargando ? 'Creando cuenta...' : 'Crear cuenta'}
                  </button>

                  <button
                    type="button"
                    className="ensing-link-btn"
                    onClick={() => switchView('login')}
                  >
                    ¿Ya tienes cuenta? Inicia sesión
                  </button>
                </div>
              </form>
            ) : view === 'recovery' ? (
              <form onSubmit={handleRecovery} style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
                <div>
                  <label style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 600, color: '#E2E8F0' }}>
                    Correo electrónico
                  </label>
                  <input
                    className="ensing-line-input"
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="nombre@ejemplo.com"
                  />
                  <p style={{ marginTop: 12, fontSize: 13, color: 'rgba(255, 255, 255, 0.65)', lineHeight: 1.5 }}>
                    Te enviaremos un correo con las instrucciones para restablecer tu contraseña.
                  </p>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
                  <button type="submit" disabled={cargando} className="ensing-pill-btn">
                    {cargando ? 'Enviando...' : 'Enviar instrucciones'}
                  </button>

                  <button
                    type="button"
                    className="ensing-link-btn"
                    onClick={() => switchView('login')}
                  >
                    Volver al inicio de sesión
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleUpdatePassword} style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
                <div>
                  <label style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 600, color: '#E2E8F0' }}>
                    Nueva contraseña
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      className="ensing-line-input"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      style={{ paddingRight: 36 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        color: 'rgba(255, 255, 255, 0.55)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        padding: 4
                      }}
                    >
                      <Ico k={showPassword ? "eyeOff" : "eye"} size={18} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
                  <button type="submit" disabled={cargando} className="ensing-pill-btn">
                    {cargando ? 'Actualizando...' : 'Guardar contraseña'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* BARRA LATERAL DERECHA NEGRA */}
        <div
          className="ensing-right-bar"
          style={{
            width: 196,
            background: '#000000',
            color: '#FFFFFF',
            padding: '44px 28px 32px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexShrink: 0,
            boxSizing: 'border-box'
          }}
        >
          <div style={{ width: '100%' }}>
            <img
              src="/brand/logo-light.png"
              alt="Ensing CRM"
              style={{ width: 126, height: 'auto', objectFit: 'contain', display: 'block', marginBottom: 42 }}
            />

            <div style={{
              color: 'rgba(255, 255, 255, 0.72)',
              fontSize: 16,
              fontWeight: 500,
              lineHeight: 1.45,
              marginBottom: 28
            }}>
              {view === 'register' ? (
                <>¿Ya tienes<br />una cuenta?</>
              ) : (
                <>¿No tienes<br />una cuenta?</>
              )}
            </div>

            <button
              type="button"
              onClick={() => switchView(view === 'register' ? 'login' : 'register')}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#FFFFFF',
                fontSize: 15,
                fontWeight: 800,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                cursor: 'pointer',
                fontFamily: 'inherit',
                transition: 'color 0.2s ease'
              }}
              onMouseEnter={e => e.currentTarget.style.color = '#06B6D4'}
              onMouseLeave={e => e.currentTarget.style.color = '#FFFFFF'}
            >
              {view === 'register' ? 'INICIAR SESIÓN' : 'REGISTRARSE'}
            </button>
          </div>

          <div style={{ fontSize: 11, color: 'rgba(255, 255, 255, 0.35)', letterSpacing: '0.02em' }}>
            Ensing CRM &bull; v2.0
          </div>
        </div>
      </div>
    </div>
  );
};
