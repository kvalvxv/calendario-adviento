import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  ArrowLeft, CalendarHeart, Check, Download, Eye, FileVideo, Gift, Heart, ImagePlus,
  LockKeyhole, LogOut, Pencil, Sparkles, Snowflake, Trash2, Video, X,
} from 'lucide-react';

const DAYS = Array.from({ length: 24 }, (_, i) => ({ day: i + 1, title: '', note: '', kind: 'sorpresa' }));
const MEDIA_BUCKET = 'advent-media';
const MAX_MEDIA_PER_DAY = 4;
const MAX_FILE_BYTES = 6 * 1024 * 1024;
const ALLOWED_MEDIA_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'video/mp4', 'video/webm', 'video/quicktime',
]);
const config = import.meta.env;
const supabase = config.VITE_SUPABASE_URL && config.VITE_SUPABASE_PUBLISHABLE_KEY
  ? createClient(config.VITE_SUPABASE_URL, config.VITE_SUPABASE_PUBLISHABLE_KEY)
  : null;

const VAPID_PUBLIC_KEY = config.VITE_VAPID_PUBLIC_KEY || '';

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(window.atob(base64), char => char.charCodeAt(0));
}

async function enablePushNotifications(role, userId = null) {
  if (!supabase) throw new Error('Supabase no está configurado.');
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Este navegador no admite notificaciones web push.');
  }
  if (!VAPID_PUBLIC_KEY) throw new Error('Falta configurar VITE_VAPID_PUBLIC_KEY en el despliegue.');
  if (Notification.permission === 'denied') {
    throw new Error('Las notificaciones están bloqueadas en el navegador. Actívalas desde los ajustes del sitio.');
  }
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('No se concedió permiso para enviar notificaciones.');

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }

  const json = subscription.toJSON();
  const endpoint = json.endpoint;
  const roleFilter = role === 'admin' ? 'admin' : 'recipient';
  let removeQuery = supabase.from('advent_push_subscriptions').delete()
    .eq('endpoint', endpoint).eq('role', roleFilter);
  if (roleFilter === 'admin' && userId) removeQuery = removeQuery.eq('created_by', userId);
  const { error: removeError } = await removeQuery;
  if (removeError) throw removeError;

  const { error } = await supabase.from('advent_push_subscriptions').insert({
    role: roleFilter,
    endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
    created_by: roleFilter === 'admin' ? userId : null,
  });
  if (error) throw error;
  return subscription;
}

async function notifyGiftPublished(day) {
  if (!supabase) return;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return;
  const { error } = await supabase.functions.invoke('send-advent-notification', {
    body: { mode: 'publish', day },
  });
  if (error) console.error('No se pudo enviar la notificación del regalo:', error);
}

function hasPasswordRecoveryCallback() {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(window.location.search);
  let recoveryStored = false;
  try { recoveryStored = window.sessionStorage.getItem('advent-password-recovery') === '1'; } catch { /* Storage may be unavailable. */ }
  return recoveryStored
    || hashParams.get('type') === 'recovery'
    || searchParams.get('type') === 'recovery'
    || searchParams.has('code')
    || searchParams.get('recovery') === '1';
}
let recoveryEventObserved = false;
const recoveryEventSubscribers = new Set();
if (supabase) {
  supabase.auth.onAuthStateChange(event => {
    if (event !== 'PASSWORD_RECOVERY') return;
    recoveryEventObserved = true;
    try { window.sessionStorage.setItem('advent-password-recovery', '1'); } catch { /* Storage may be unavailable. */ }
    recoveryEventSubscribers.forEach(subscriber => subscriber());
  });
}
//const pacificDate = new Intl.DateTimeFormat('en-US', {
//  timeZone: 'America/Bogota', month: 'numeric', day: 'numeric',
//}).formatToParts(new Date());
//const pacificMonth = Number(pacificDate.find(part => part.type === 'month')?.value);
//const currentDay = pacificMonth === 12 ? Number(pacificDate.find(part => part.type === 'day')?.value) : 0;

function getBogotaCurrentDay () {
  const parts = new Intl.DateTimeFormat('en-Us', {
    timeZone: 'America/Bogota',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date());
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const day = Number(parts.find(part => part.type === 'day')?.value);

  return month === 12 ? day : 0;
}
function Notice({ text }) { return text ? <div className="toast"><Check size={15}/>{text}</div> : null; }

async function saveImageToDevice(media, day, position) {
  const response = await fetch(media.signedUrl);
  if (!response.ok) throw new Error('No se pudo descargar la imagen.');
  const blob = await response.blob();
  const storedName = media.storage_path?.split('/').pop() || '';
  const pathSuffix = storedName.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  const mimeSuffix = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif' })[media.mime_type];
  const suffix = pathSuffix || mimeSuffix || 'jpg';
  const filename = `recuerdo-dia-${String(day).padStart(2, '0')}-${String(position + 1).padStart(2, '0')}.${suffix}`;
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  return 'downloaded';
}

function GiftRevealModal({ gift, opened, media = [], mediaLoading = false, mediaError = '', onReveal, onClose, preview = false }) {
  const [savingImagePosition, setSavingImagePosition] = useState(null);
  const [saveFeedback, setSaveFeedback] = useState('');
  if (!gift) return null;
  const titleId = `gift-title-${gift.day}`;
  const saveImage = async (item, position) => {
    setSavingImagePosition(position);
    setSaveFeedback('');
    try {
      await saveImageToDevice(item, gift.day, position);
      setSaveFeedback('Descarga iniciada; revisa Descargas o Archivos en tu teléfono.');
    } catch (error) {
      setSaveFeedback('No se pudo descargar la imagen. Inténtalo de nuevo.');
    } finally {
      setSavingImagePosition(null);
    }
  };

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className={`modal ${preview ? 'gift-preview-modal' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button className="close" onClick={onClose} aria-label="Cerrar"><X size={18}/></button>
      {preview && <span className="preview-badge"><Eye size={13}/> VISTA PREVIA PRIVADA</span>}
      <span className="modal-day">DÍA {String(gift.day).padStart(2, '0')}</span>
      <div className="modal-icon"><Gift size={24}/></div>
      <h2 id={titleId}>{opened ? (gift.title || 'Un día para recordar') : 'Una sorpresa te espera'}</h2>
      <p className="modal-sub">{opened ? (gift.note || 'Este momento es nuestro. ❤️') : 'He guardado algo especial para este día.'}</p>
      {!opened && <button className="primary" onClick={onReveal}>Abrir mi sorpresa <Sparkles size={15}/></button>}
      {opened && mediaLoading && <p className="media-loading">Preparando nuestro recuerdo…</p>}
      {mediaError && <p className="error-message" role="alert">{mediaError}</p>}
      {opened && media.length > 0 && <div className="gift-media">{media.map((item, index) => item.media_type === 'video'
        ? <video key={item.id} src={item.signedUrl} controls playsInline preload="metadata"/>
        : <div className="gift-media-item" key={item.id}><img src={item.signedUrl} alt="Un recuerdo especial" loading="lazy"/><button type="button" className="save-image-button" onClick={() => saveImage(item, index)} disabled={savingImagePosition === index}><Download size={14}/>{savingImagePosition === index ? 'Preparando…' : 'Descargar imagen'}</button></div>)}</div>}
      {saveFeedback && <p className="media-save-feedback" role="status">{saveFeedback}</p>}
    </section>
  </div>;
}

async function signedMedia(rows) {
  if (!rows?.length || !supabase) return [];
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET)
    .createSignedUrls(rows.map(row => row.storage_path), 60 * 60);
  if (error) throw error;
  return rows.map((row, index) => ({ ...row, signedUrl: data?.[index]?.signedUrl || '' }));
}

function PublicCalendar() {
  const [gifts, setGifts] = useState({});
  const [selected, setSelected] = useState(null);
  const [opened, setOpened] = useState(false);
  const [openedMedia, setOpenedMedia] = useState([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [pushStatus, setPushStatus] = useState('');
  const [pushBusy, setPushBusy] = useState(false);
  const [currentDay, setCurrentDay] = useState(getBogotaCurrentDay);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentDay(getBogotaCurrentDay());

    }, 15_000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!supabase || !currentDay) return undefined;
    let active = true;
    const loadGifts = async () => {
      const { data, error } = await supabase.from('advent_gifts').select('day,title,note,kind').lte('day', currentDay);
      if (active && !error && data) setGifts(Object.fromEntries(data.map(row => [row.day, row])));
    };
    loadGifts();
    const channel = supabase.channel('public-advent-gifts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'advent_gifts' }, loadGifts)
      .subscribe();
    const refreshTimer = window.setInterval(loadGifts, 15_000);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      supabase.removeChannel(channel);
    };
  }, [currentDay]);

  const activateRecipientNotifications = async () => {
    setPushBusy(true); setPushStatus('');
    try {
      await enablePushNotifications('recipient');
      setPushStatus('¡Listo! Recibirás un aviso cuando haya una nueva sorpresa. ❤️');
    } catch (error) {
      setPushStatus(error.message || 'No se pudieron activar las notificaciones.');
    } finally { setPushBusy(false); }
  };

  const openDoor = (day) => {
    if (!currentDay || day > currentDay) {
      setNotice('Esta sorpresa se abre en diciembre ✨');
      setTimeout(() => setNotice(''), 2200);
      return;
    }
    if (!gifts[day]?.title?.trim()) {
      setNotice('Esta sorpresa todavía se está preparando. Vuelve pronto ❤️');
      setTimeout(() => setNotice(''), 2600);
      return;
    }
    setSelected(gifts[day]);
    setOpened(false);
    setOpenedMedia([]);
  };

  const revealGift = async () => {
    setOpened(true);
    setOpenedMedia([]);
    if (!supabase || !selected) return;
    setMediaLoading(true);
    const { data, error } = await supabase.from('advent_gift_media')
      .select('id,storage_path,mime_type,media_type').eq('day', selected.day).order('created_at');
    if (!error && data?.length) {
      try { setOpenedMedia(await signedMedia(data)); } catch { setOpenedMedia([]); }
    }
    setMediaLoading(false);
  };

  return <main className="page">
    <div className="ambient ambient-one"/><div className="ambient ambient-two"/>
    <header className="topbar"><a className="brand" href="/"><span className="brand-icon"><Heart size={16} fill="currentColor"/></span> PARA NOSOTROS</a><a className="admin-link" href="/admin" aria-label="Administrar calendario"><LockKeyhole size={15}/></a></header>
    <section className="hero"><div className="eyebrow"><Sparkles size={14}/> DICIEMBRE, A NUESTRA MANERA <Sparkles size={14}/></div><h1>24 días,<br/><em>24 razones</em><br/>para sonreír.</h1><p className="intro">Un pequeño detalle cada día, hasta que llegue la Navidad.<br/>Hecho con mucho cariño, especialmente para ti.</p><div className="signature">con amor <Heart size={13} fill="currentColor"/></div></section>
    <section className="calendar-section"><div className="section-heading"><div><span className="kicker">TU CUENTA ATRÁS</span><h2>Abre una sorpresa</h2></div><span className="little-heart"><Heart size={17} fill="currentColor"/></span></div>
      <button type="button" className="text-button" onClick={activateRecipientNotifications} disabled={pushBusy}>{pushBusy ? 'Activando avisos…' : 'Activar notificaciones de sorpresas' } <Heart size={14}/></button>
      {pushStatus && <p className="media-save-feedback" role="status">{pushStatus}</p>}
      <div className="calendar-grid">{DAYS.map((item, i) => {
        const dateReleased = currentDay > 0 && item.day <= currentDay;
        const unlocked = dateReleased && Boolean(gifts[item.day]?.title?.trim());
        return <button key={item.day} className={`door door-${(i % 4) + 1} ${!unlocked ? 'locked' : ''}`} onClick={() => openDoor(item.day)} aria-label={`Día ${item.day}`}>
          <span className="door-spark">{i % 3 === 0 ? '✳' : i % 3 === 1 ? '✦' : '·'}</span><span className="door-num">{String(item.day).padStart(2, '0')}</span><span className="door-bottom">{unlocked ? <Gift size={13}/> : <LockKeyhole size={12}/>}</span>
        </button>;
      })}</div>
      <p className="calendar-note"><Snowflake size={14}/> Cada día guarda algo especial, solo para ti.</p>
    </section>
    <footer><span>HECHO A MANO, PENSADO PARA TI</span><Heart size={13} fill="currentColor"/><span>NAVIDAD 2026</span></footer>
    <Notice text={notice}/>
    {selected && <GiftRevealModal gift={selected} opened={opened} media={openedMedia} mediaLoading={mediaLoading} onReveal={revealGift} onClose={() => setSelected(null)}/>}
  </main>;
}

function AdminPushSetup({ session }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const activate = async () => {
    setBusy(true); setMessage('');
    try {
      await enablePushNotifications('admin', session.user.id);
      setMessage('Este dispositivo recibirá un recordatorio a las 00:05 si falta el regalo del día.');
    } catch (error) {
      setMessage(error.message || 'No se pudieron activar los recordatorios.');
    } finally { setBusy(false); }
  };
  return <div className="setup-card">
    <h2>Recordatorios para ti</h2>
    <p>Activa las notificaciones en este dispositivo. Si a las 00:05 falta el regalo del día, te avisaré.</p>
    <button type="button" className="text-button" onClick={activate} disabled={busy}>{busy ? 'Activando…' : 'Activar mis recordatorios'} <LockKeyhole size={14}/></button>
    {message && <p className="media-save-feedback" role="status">{message}</p>}
  </div>;
}

function AdminPage({ startRecovery = false }) {
  const [session, setSession] = useState(null);
  const [authState, setAuthState] = useState('loading');
  const [recoveryMode, setRecoveryMode] = useState(() => startRecovery || recoveryEventObserved || hasPasswordRecoveryCallback());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [days, setDays] = useState(DAYS);
  const [selected, setSelected] = useState(null);
  const [giftPreview, setGiftPreview] = useState(null);
  const [previewMedia, setPreviewMedia] = useState([]);
  const [previewMediaLoading, setPreviewMediaLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewRequestId = useRef(0);
  const [draft, setDraft] = useState({ title: '', note: '', kind: 'sorpresa' });
  const [savedMedia, setSavedMedia] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [authenticating, setAuthenticating] = useState(false);
  const intentionalSignOut = useRef(false);
  const readyCount = useMemo(() => days.filter(day => day.title.trim()).length, [days]);

  useEffect(() => {
    if (!supabase) { setAuthState('unconfigured'); return undefined; }
    const { data: listener } = supabase.auth.onAuthStateChange((event, currentSession) => {
      setSession(currentSession);
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        setAuthState(currentSession ? 'checking' : 'signed-out');
        if (event === 'INITIAL_SESSION' && hasPasswordRecoveryCallback() && !currentSession) {
          setError('No se pudo validar este enlace. Si ya venció, espera un poco y solicita uno nuevo desde aquí.');
        }
      }
      if (event === 'PASSWORD_RECOVERY') { setRecoveryMode(true); setAuthState('checking'); }
      if (event === 'SIGNED_OUT') {
        setRecoveryMode(false);
        setAuthState('signed-out');
        if (intentionalSignOut.current) intentionalSignOut.current = false;
        else setError('Supabase cerró la sesión guardada porque no pudo renovarla. Si viste un error 429, espera unos minutos antes de volver a iniciar sesión.');
      }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || !supabase || recoveryMode) return undefined;
    let active = true;
    (async () => {
      setAuthState('checking'); setError('');
      const { data: admin, error: adminError } = await supabase.from('calendar_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
      if (!active) return;
      if (adminError) {
        const expiredSession = Number(adminError.status) === 401;
        setError(expiredSession
          ? 'La sesión guardada ya no es válida. La cerré en este navegador. Espera unos minutos antes de volver a iniciar sesión.'
          : `La sesión inició, pero no se pudo verificar el acceso de administrador: ${adminError.message}`);
        if (expiredSession) {
          intentionalSignOut.current = true;
          await supabase.auth.signOut({ scope: 'local' });
          if (!active) return;
          setSession(null);
          setAuthState('signed-out');
          return;
        }
        setAuthState('access-error');
        return;
      }
      if (!admin) { setAuthState('denied'); return; }
      const { data, error: loadError } = await supabase.from('advent_gifts').select('day,title,note,kind').order('day');
      if (!active) return;
      if (loadError) { setError(loadError.message); setAuthState('ready'); return; }
      const byDay = new Map((data || []).map(row => [row.day, row]));
      setDays(DAYS.map(day => ({ ...day, ...(byDay.get(day.day) || {}) })));
      setAuthState('ready');
    })();
    return () => { active = false; };
  }, [session, recoveryMode]);

  const login = async event => {
    event.preventDefault(); setError(''); setAuthenticating(true);
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) {
        const rateLimited = signInError.status === 429
          || signInError.code === 'over_request_rate_limit'
          || /too many requests|rate limit/i.test(signInError.message || '');
        setError(rateLimited
          ? 'Supabase limitó temporalmente los intentos. Cierra las demás pestañas, espera unos minutos y vuelve a intentar una sola vez.'
          : `No se pudo iniciar sesión: ${signInError.message}`);
        return;
      }
      if (!data.session) { setError('Supabase no devolvió una sesión. Intenta de nuevo.'); return; }
      setSession(data.session);
      setAuthState('checking');
    } catch (signInError) {
      setError(`No se pudo completar el inicio de sesión: ${signInError.message || 'error de conexión'}`);
    } finally { setAuthenticating(false); }
  };
  const sendRecoveryEmail = async () => {
    if (!email.trim()) { setError('Escribe tu correo y luego pulsa “Olvidé mi contraseña”.'); return; }
    setError('');
    const redirectTo = `${window.location.origin}/admin`;
    const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (recoveryError) {
      const rateLimited = /rate limit|email_send_rate_limit/i.test(recoveryError.message || '');
      setError(rateLimited
        ? 'Supabase limitó temporalmente los correos. Revisa el mensaje anterior o espera antes de solicitar otro.'
        : 'No se pudo enviar el correo. Revisa tu conexión y la configuración de enlaces de Supabase.');
      return;
    }
    setNotice('Te envié un enlace para crear una contraseña nueva');
    setTimeout(() => setNotice(''), 4000);
  };
  const updatePassword = async event => {
    event.preventDefault(); setError('');
    if (newPassword.length < 8) { setError('Usa una contraseña de al menos 8 caracteres.'); return; }
    if (newPassword !== confirmPassword) { setError('Las contraseñas no coinciden.'); return; }
    const { error: passwordError } = await supabase.auth.updateUser({ password: newPassword });
    if (passwordError) { setError('No se pudo actualizar la contraseña. Solicita un enlace nuevo e inténtalo otra vez.'); return; }
    try { window.sessionStorage.removeItem('advent-password-recovery'); } catch { /* Storage may be unavailable. */ }
    setNewPassword(''); setConfirmPassword(''); setPassword(''); setRecoveryMode(false);
    intentionalSignOut.current = true;
    await supabase.auth.signOut({ scope: 'local' });
    setNotice('Contraseña actualizada. Ya puedes iniciar sesión.');
    setTimeout(() => setNotice(''), 3500);
  };
  const logout = async () => {
    setError('');
    intentionalSignOut.current = true;
    await supabase.auth.signOut({ scope: 'local' });
    setSession(null);
    setSelected(null);
  };

  const editDay = async day => {
    setSelected(day); setDraft({ title: day.title, note: day.note, kind: day.kind || 'sorpresa' });
    setSavedMedia([]); setSelectedFiles([]); setMediaLoading(true); setError('');
    const { data, error: mediaError } = await supabase.from('advent_gift_media')
      .select('id,day,storage_path,mime_type,media_type,created_at').eq('day', day.day).order('created_at');
    if (mediaError) { setError('No se pudieron cargar las fotos y videos. Ejecuta la actualización de Supabase del README.'); setMediaLoading(false); return; }
    try { setSavedMedia(await signedMedia(data || [])); } catch { setError('No se pudieron preparar las vistas previas de los archivos.'); }
    setMediaLoading(false);
  };

  const previewDay = async day => {
    const requestId = ++previewRequestId.current;
    setGiftPreview({ day: day.day, title: day.title, note: day.note });
    setPreviewMedia([]);
    setPreviewError('');
    setPreviewMediaLoading(true);
    try {
      const { data, error: mediaError } = await supabase.from('advent_gift_media')
        .select('id,storage_path,mime_type,media_type').eq('day', day.day).order('created_at');
      if (mediaError) throw mediaError;
      const media = await signedMedia(data || []);
      if (requestId === previewRequestId.current) setPreviewMedia(media);
    } catch {
      if (requestId === previewRequestId.current) setPreviewError('No se pudieron cargar las fotos o videos de esta sorpresa.');
    } finally {
      if (requestId === previewRequestId.current) setPreviewMediaLoading(false);
    }
  };

  const closeGiftPreview = () => {
    previewRequestId.current += 1;
    setGiftPreview(null);
    setPreviewMedia([]);
    setPreviewError('');
    setPreviewMediaLoading(false);
  };

  const stageFiles = event => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    const invalidType = files.find(file => !ALLOWED_MEDIA_TYPES.has(file.type));
    const oversized = files.find(file => file.size > MAX_FILE_BYTES);
    if (invalidType) { setError(`El formato de “${invalidType.name}” no está admitido. Usa JPG, PNG, WebP, GIF, HEIC, MP4, WebM o MOV.`); return; }
    if (oversized) { setError(`“${oversized.name}” supera el máximo de 6 MB.`); return; }
    if (savedMedia.length + selectedFiles.length + files.length > MAX_MEDIA_PER_DAY) { setError(`Cada cajita permite hasta ${MAX_MEDIA_PER_DAY} fotos o videos.`); return; }
    setError(''); setSelectedFiles(previous => [...previous, ...files]);
  };

  const deleteMedia = async media => {
    setError('');
    const { error: storageError } = await supabase.storage.from(MEDIA_BUCKET).remove([media.storage_path]);
    if (storageError) { setError('No se pudo quitar el archivo del almacenamiento.'); return false; }
    const { error: rowError } = await supabase.from('advent_gift_media').delete().eq('id', media.id);
    if (rowError) { setError('Se quitó el archivo, pero no se pudo actualizar su registro.'); return false; }
    setSavedMedia(previous => previous.filter(item => item.id !== media.id));
    return true;
  };

  const save = async () => {
    if (savedMedia.length + selectedFiles.length > MAX_MEDIA_PER_DAY) { setError(`Cada cajita permite hasta ${MAX_MEDIA_PER_DAY} archivos.`); return; }
    setSaving(true); setError('');
    const record = { day: selected.day, title: draft.title.trim(), note: draft.note.trim(), kind: draft.kind };
    const { error: saveError } = await supabase.from('advent_gifts').upsert(record, { onConflict: 'day' });
    if (saveError) { setSaving(false); setError('No se pudo guardar la sorpresa. Comprueba la conexión con Supabase.'); return; }

    const uploadedPaths = [];
    try {
      for (const file of selectedFiles) {
        const extension = file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() || 'bin';
        const path = `day-${String(selected.day).padStart(2, '0')}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, {
          cacheControl: '3600', contentType: file.type, upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
      }
      if (uploadedPaths.length) {
        const mediaRows = selectedFiles.map((file, index) => ({
          day: selected.day,
          storage_path: uploadedPaths[index],
          mime_type: file.type,
          media_type: file.type.startsWith('video/') ? 'video' : 'image',
        }));
        const { error: metadataError } = await supabase.from('advent_gift_media').insert(mediaRows);
        if (metadataError) throw metadataError;
      }
      setDays(previous => previous.map(day => day.day === selected.day ? { ...day, ...record } : day));
      if (record.title && selected.day <= getBogotaCurrentDay()) {
        void notifyGiftPublished(selected.day);
      }
      setSelected(null); setSelectedFiles([]); setSavedMedia([]);
      setNotice('Sorpresa guardada'); setTimeout(() => setNotice(''), 2200);
    } catch (uploadError) {
      if (uploadedPaths.length) await supabase.storage.from(MEDIA_BUCKET).remove(uploadedPaths);
      setError(uploadError.message?.includes('advent-media') || uploadError.message?.includes('Bucket')
        ? 'No se pudo subir el archivo. Revisa que el almacenamiento privado de Supabase esté configurado.'
        : 'No se pudo subir o guardar uno de los archivos. La sorpresa quedó sin cambios en sus fotos y videos.');
    } finally { setSaving(false); }
  };

  const removeGift = async () => {
    setSaving(true); setError('');
    if (savedMedia.length) {
      const { error: storageError } = await supabase.storage.from(MEDIA_BUCKET).remove(savedMedia.map(media => media.storage_path));
      if (storageError) { setSaving(false); setError('No se pudieron quitar las fotos o videos.'); return; }
    }
    const { error: removeError } = await supabase.from('advent_gifts').delete().eq('day', selected.day);
    setSaving(false);
    if (removeError) { setError('No se pudo quitar la sorpresa.'); return; }
    setDays(previous => previous.map(day => day.day === selected.day ? { ...day, title: '', note: '', kind: 'sorpresa' } : day));
    setSelected(null); setSavedMedia([]); setSelectedFiles([]);
  };

  return <main className="admin-page"><div className="ambient ambient-one"/><div className="ambient ambient-two"/><header className="topbar"><a className="brand" href="/"><span className="brand-icon"><Heart size={16} fill="currentColor"/></span> PARA NOSOTROS</a>{session && <button className="edit-toggle" onClick={logout}><LogOut size={15}/> Cerrar sesión</button>}</header>
    <section className="admin-shell"><a className="back-link" href="/"><ArrowLeft size={14}/> Ver calendario público</a><div className="admin-heading"><div className="admin-mark"><CalendarHeart size={22}/></div><span className="kicker">ESPACIO PRIVADO</span><h1>Tu panel de<br/><em>preparativos.</em></h1><p>Aquí puedes preparar cada sorpresa a tu ritmo. Lo que escribas no aparece en el calendario hasta el día correspondiente.</p></div>
      {authState === 'unconfigured' && <div className="setup-card"><LockKeyhole size={19}/><h2>Conecta el almacenamiento privado</h2><p>Para proteger tu lista y sincronizarla con el calendario público, configura el proyecto gratuito de Supabase. Sigue los pasos del README y añade sus claves como variables de entorno.</p></div>}
      {(authState === 'loading' || authState === 'checking') && <p className="center-state">Comprobando acceso seguro…</p>}
      {recoveryMode && <form className="login-card" onSubmit={updatePassword}><h2>Elige una contraseña nueva</h2><p>Usa una clave que solo tú conozcas. La contraseña nueva debe tener al menos 8 caracteres.</p><label>Contraseña nueva<input type="password" autoComplete="new-password" minLength="8" required value={newPassword} onChange={event => setNewPassword(event.target.value)}/></label><label>Confirma la contraseña<input type="password" autoComplete="new-password" minLength="8" required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}/></label>{error && <p className="error-message">{error}</p>}<button className="primary" type="submit" disabled={!session || authState === 'loading'}>{session ? 'Guardar contraseña' : 'Validando el enlace…'} <LockKeyhole size={15}/></button></form>}
      {!recoveryMode && authState === 'signed-out' && <form className="login-card" onSubmit={login}><h2>Entrar como administrador</h2><p>Esta página es solo para quien prepara las sorpresas.</p><label>Correo electrónico<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} placeholder="tu correo"/></label><label>Contraseña<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} placeholder="Tu contraseña"/></label>{error && <p className="error-message">{error}</p>}<button className="primary" type="submit" disabled={authenticating}>{authenticating ? 'Verificando…' : 'Entrar al panel'} <LockKeyhole size={15}/></button><button className="text-button recovery-link" type="button" onClick={sendRecoveryEmail}>Olvidé mi contraseña</button></form>}
      {!recoveryMode && authState === 'access-error' && <div className="setup-card"><LockKeyhole size={19}/><h2>No se pudo verificar el acceso</h2><p>{error}</p><button className="text-button" onClick={logout}>Volver al inicio de sesión</button></div>}
      {!recoveryMode && authState === 'denied' && <div className="setup-card"><LockKeyhole size={19}/><h2>Esta cuenta no tiene acceso de administrador</h2><p>Inicia sesión con la cuenta autorizada en Supabase. Las sorpresas siguen protegidas.</p><button className="text-button" onClick={logout}>Cerrar sesión</button></div>}
      {!recoveryMode && authState === 'ready' && <>
        <div className="admin-stats"><div><span className="stat-value">{readyCount}<small> / 24</small></span><span className="stat-label">sorpresas preparadas</span></div><span className="stat-divider"/><div><span className="stat-value">{24 - readyCount}<small> / 24</small></span><span className="stat-label">días por preparar</span></div></div>
        <AdminPushSetup session={session} />
        {error && <p className="error-message admin-error">{error}</p>}
        <div className="admin-day-list">{days.map(day => <div key={day.day} className={`admin-day ${day.title.trim() ? 'complete' : ''}`}>
          <button type="button" className="admin-day-edit" onClick={() => editDay(day)}><span className="admin-day-number">{String(day.day).padStart(2, '0')}</span><span className="admin-day-copy"><b>{day.title || 'Añadir sorpresa'}</b><small>{day.title ? (day.kind === 'plan' ? 'Cita o plan' : day.kind === 'carta' ? 'Carta' : day.kind === 'detalle' ? 'Detalle' : 'Sorpresa lista') : 'Todavía vacía'}</small></span><Pencil size={15}/></button>
          <button type="button" className="admin-day-preview" onClick={() => previewDay(day)} aria-label={`Vista previa del regalo del día ${day.day}`}><Eye size={14}/><span>Ver</span></button>
        </div>)}</div>
      </>}
    </section><footer><span>SOLO TÚ PUEDES VER ESTE PANEL</span><Heart size={13} fill="currentColor"/><span>ADMINISTRACIÓN PRIVADA</span></footer><Notice text={notice}/>
    {selected && <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && setSelected(null)}><section className="modal admin-modal" role="dialog" aria-modal="true"><button className="close" onClick={() => setSelected(null)} aria-label="Cerrar"><X size={18}/></button><span className="modal-day">PREPARAR DÍA {String(selected.day).padStart(2, '0')}</span><div className="modal-icon"><Gift size={24}/></div><h2>Prepara su sorpresa</h2><p className="modal-sub">Puedes cambiarla o completarla en cualquier momento.</p><label>¿Qué regalo va aquí?<input autoFocus value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} placeholder="Ej. Una carta, su chocolate favorito…" maxLength={100}/></label><label>Un mensajito (opcional)<textarea rows="3" value={draft.note} onChange={event => setDraft({ ...draft, note: event.target.value })} placeholder="Unas palabras para acompañar el regalo…" maxLength={300}/></label><label>Tipo de sorpresa<select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value })}><option value="sorpresa">Sorpresa</option><option value="plan">Una cita o plan</option><option value="detalle">Un detalle</option><option value="carta">Una carta</option></select></label>
      <div className="media-editor"><div className="media-editor-heading"><span><ImagePlus size={16}/> Fotos y videos</span><small>{savedMedia.length + selectedFiles.length}/{MAX_MEDIA_PER_DAY}</small></div><p>Puedes añadir hasta {MAX_MEDIA_PER_DAY} archivos de 6 MB por cajita.</p>{mediaLoading && <span className="media-loading">Cargando archivos…</span>}{savedMedia.map(media => <div className="media-row" key={media.id}>{media.media_type === 'video' ? <video src={media.signedUrl} controls playsInline preload="metadata"/> : <img src={media.signedUrl} alt="Vista previa de la foto" loading="lazy"/>}<span>{media.mime_type}</span><button type="button" aria-label="Quitar archivo" onClick={() => deleteMedia(media)}><Trash2 size={15}/></button></div>)}{selectedFiles.map((file, index) => <div className="file-row" key={`${file.name}-${index}`}>{file.type.startsWith('video/') ? <FileVideo size={17}/> : <ImagePlus size={17}/>}<span>{file.name}<small>{(file.size / (1024 * 1024)).toFixed(1)} MB · pendiente de guardar</small></span><button type="button" aria-label="Quitar archivo" onClick={() => setSelectedFiles(previous => previous.filter((_, current) => current !== index))}><Trash2 size={15}/></button></div>)}<label className={`upload-button ${savedMedia.length + selectedFiles.length >= MAX_MEDIA_PER_DAY ? 'upload-disabled' : ''}`}><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,video/mp4,video/webm,video/quicktime" multiple disabled={savedMedia.length + selectedFiles.length >= MAX_MEDIA_PER_DAY} onChange={stageFiles}/><span><ImagePlus size={15}/> Añadir foto o video</span><Video size={15}/></label></div>
      {error && <p className="error-message">{error}</p>}<button className="primary" onClick={save} disabled={saving || mediaLoading}>{saving ? 'Guardando…' : 'Guardar sorpresa'} <Heart size={15} fill="currentColor"/></button>{(selected.title || savedMedia.length > 0) && <button className="text-button" onClick={removeGift} disabled={saving}>Quitar sorpresa y sus archivos</button>}</section></div>}
    {giftPreview && <GiftRevealModal gift={giftPreview} opened media={previewMedia} mediaLoading={previewMediaLoading} mediaError={previewError} preview onClose={closeGiftPreview}/>}
  </main>;
}

export default function App() {
  const [recoveryEvent, setRecoveryEvent] = useState(() => recoveryEventObserved || hasPasswordRecoveryCallback());
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(error => console.error('No se pudo registrar el service worker:', error));
    }
  }, []);
  useEffect(() => {
    const onRecovery = () => setRecoveryEvent(true);
    recoveryEventSubscribers.add(onRecovery);
    if (recoveryEventObserved) onRecovery();
    return () => recoveryEventSubscribers.delete(onRecovery);
  }, []);
  const recoveryLink = hasPasswordRecoveryCallback();
  return window.location.pathname === '/admin' || window.location.pathname === '/admin/' || recoveryLink || recoveryEvent
    ? <AdminPage key={recoveryEvent || recoveryLink ? 'recovery' : 'admin'} startRecovery={recoveryEvent || recoveryLink}/>
    : <PublicCalendar/>;
}
