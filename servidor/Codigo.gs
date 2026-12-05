/**
 * Servidor del sitio (Google Apps Script vinculado a una hoja de cálculo).
 *
 * - Clases: por fecha y sede, si hay clase o no (por ejemplo, una clase confirmada en un feriado).
 * - Eventos: clases regionales, seminarios u otras fechas especiales, cualquier día de la semana.
 * - Usuarios: un administrador (mantenimiento) y los sensei, cada uno con sus sedes.
 * - Contacto: recibe el formulario del sitio, lo guarda y lo reenvía por mail.
 *
 * Propiedades del script (Configuración del proyecto → Propiedades del script):
 *   ADMIN_USUARIO, ADMIN_CLAVE  administrador principal (no se guarda en la hoja)
 *   CONTACTO_EMAIL              dirección que recibe los mensajes del formulario
 * Ver servidor/LEEME.md.
 */

var SEDES = ['caballito', 'ramos-mejia'];
var SEDES_EVENTO = ['caballito', 'ramos-mejia', 'otro'];
var ROLES = ['admin', 'sensei'];
var ZONA = 'America/Argentina/Buenos_Aires';
var DURACION_SESION = 6 * 60 * 60;   // segundos
var MAX_FALLOS_USUARIO = 10;          // intentos fallidos por usuario antes de bloquearlo
var MAX_FALLOS_TOTAL = 50;            // intentos fallidos en total antes de bloquear el ingreso
var BLOQUEO = 15 * 60;                // segundos
var MAX_MENSAJES_HORA = 30;           // mensajes del formulario de contacto por hora

var HOJAS = {
  clases: { columnas: ['fecha', 'sede', 'hay_clase', 'actualizado', 'por'], texto: ['A'] },
  eventos: { columnas: ['id', 'fecha', 'inicio', 'fin', 'titulo', 'sede', 'lugar', 'detalle', 'actualizado', 'por'], texto: ['B', 'C', 'D'] },
  usuarios: { columnas: ['usuario', 'rol', 'sedes', 'sal', 'hash', 'creado'], texto: [] },
  mensajes: { columnas: ['fecha', 'nombre', 'email', 'sede', 'mensaje'], texto: [] },
};

/* ------------------------------------------------------------------ Entrada */

/** Lectura pública: cambios de clases y eventos desde hace una semana en adelante. */
function doGet(e) {
  var accion = (e && e.parameter && e.parameter.accion) || 'leer';
  if (accion !== 'leer') return responder({ ok: false, error: 'accion' });
  return responder({ ok: true, cambios: leerCambios(), eventos: leerEventos() });
}

/** Escritura. El cuerpo es JSON enviado como text/plain (evita la consulta previa de CORS). */
function doPost(e) {
  var datos;
  try {
    datos = JSON.parse(e.postData.contents);
  } catch (err) {
    return responder({ ok: false, error: 'formato' });
  }
  var publicas = { ingresar: ingresar, contacto: contacto };
  var privadas = {
    sesion: function (d, s) { return { ok: true, usuario: s.usuario, rol: s.rol, sedes: s.sedes, principal: !!s.principal }; },
    guardar: guardarClase,
    evento_guardar: guardarEvento,
    evento_borrar: borrarEvento,
    usuarios_listar: listarUsuarios,
    usuario_guardar: guardarUsuario,
    usuario_borrar: borrarUsuario,
    clave_cambiar: cambiarClave,
  };
  if (publicas[datos.accion]) return responder(publicas[datos.accion](datos));
  if (!privadas[datos.accion]) return responder({ ok: false, error: 'accion' });
  var sesion = leerSesion(datos.token);
  if (!sesion) return responder({ ok: false, error: 'sesion' });
  return responder(privadas[datos.accion](datos, sesion));
}

/* ------------------------------------------------------------------ Sesiones y usuarios */

function ingresar(datos) {
  var cache = CacheService.getScriptCache();
  var usuario = String(datos.usuario || '').trim();
  var claveFallos = 'fallos:' + usuario.toLowerCase();
  var fallosUsuario = Number(cache.get(claveFallos) || 0);
  var fallosTotal = Number(cache.get('fallos') || 0);
  if (fallosUsuario >= MAX_FALLOS_USUARIO || fallosTotal >= MAX_FALLOS_TOTAL) return { ok: false, error: 'bloqueado' };

  var cuenta = verificar(usuario, String(datos.clave || ''));
  if (cuenta === 'sin-configurar') return { ok: false, error: 'sin-configurar' };
  if (!cuenta) {
    cache.put(claveFallos, String(fallosUsuario + 1), BLOQUEO);
    cache.put('fallos', String(fallosTotal + 1), BLOQUEO);
    return { ok: false, error: 'credenciales' };
  }
  var token = Utilities.getUuid();
  cache.put('sesion:' + token, JSON.stringify(cuenta), DURACION_SESION);
  return { ok: true, token: token, usuario: cuenta.usuario, rol: cuenta.rol, sedes: cuenta.sedes, principal: !!cuenta.principal };
}

/** Devuelve la cuenta si usuario y clave son correctos; null si no; 'sin-configurar' si falta el administrador. */
function verificar(usuario, clave) {
  var props = PropertiesService.getScriptProperties();
  var adminUsuario = props.getProperty('ADMIN_USUARIO');
  var adminClave = props.getProperty('ADMIN_CLAVE');
  if (!adminUsuario || !adminClave) return 'sin-configurar';
  if (usuario === adminUsuario) {
    return clave === adminClave ? { usuario: usuario, rol: 'admin', sedes: SEDES.slice(), principal: true } : null;
  }
  var fila = buscarUsuario(usuario);
  if (!fila || !clave) return null;
  if (hashClave(fila.sal, clave) !== fila.hash) return null;
  return { usuario: fila.usuario, rol: fila.rol, sedes: fila.sedes };
}

function leerSesion(token) {
  if (!token) return null;
  var guardada = CacheService.getScriptCache().get('sesion:' + token);
  if (!guardada) return null;
  var sesion = JSON.parse(guardada);
  if (sesion.principal) return sesion;
  var fila = buscarUsuario(sesion.usuario);   // si el usuario fue borrado o cambió de rol, vale lo actual
  if (!fila) return null;
  return { usuario: fila.usuario, rol: fila.rol, sedes: fila.sedes };
}

function buscarUsuario(usuario) {
  if (!usuario) return null;
  var filas = obtenerHoja('usuarios').getDataRange().getValues();
  for (var i = 1; i < filas.length; i++) {
    if (String(filas[i][0]).toLowerCase() === usuario.toLowerCase()) {
      return {
        fila: i + 1, usuario: String(filas[i][0]), rol: String(filas[i][1]),
        sedes: String(filas[i][2] || '').split(',').filter(function (s) { return SEDES.indexOf(s) >= 0; }),
        sal: String(filas[i][3]), hash: String(filas[i][4]),
      };
    }
  }
  return null;
}

function hashClave(sal, clave) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + clave, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

function listarUsuarios(datos, sesion) {
  if (sesion.rol !== 'admin') return { ok: false, error: 'permiso' };
  var filas = obtenerHoja('usuarios').getDataRange().getValues();
  var usuarios = [];
  for (var i = 1; i < filas.length; i++) {
    usuarios.push({ usuario: String(filas[i][0]), rol: String(filas[i][1]), sedes: String(filas[i][2] || '').split(',').filter(Boolean) });
  }
  return { ok: true, usuarios: usuarios };
}

function guardarUsuario(datos, sesion) {
  if (sesion.rol !== 'admin') return { ok: false, error: 'permiso' };
  var usuario = String(datos.usuario || '').trim();
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(usuario)) return { ok: false, error: 'usuario-invalido' };
  if (usuario.toLowerCase() === String(PropertiesService.getScriptProperties().getProperty('ADMIN_USUARIO') || '').toLowerCase()) {
    return { ok: false, error: 'usuario-reservado' };
  }
  if (ROLES.indexOf(datos.rol) < 0) return { ok: false, error: 'datos' };
  var sedes = (datos.rol === 'admin' ? SEDES : (datos.sedes || [])).filter(function (s) { return SEDES.indexOf(s) >= 0; });
  if (!sedes.length) return { ok: false, error: 'sin-sedes' };
  var clave = String(datos.clave || '');
  if (clave && clave.length < 8) return { ok: false, error: 'clave-corta' };

  return conBloqueo(function () {
    var hoja = obtenerHoja('usuarios');
    var existente = buscarUsuario(usuario);
    if (!existente && !clave) return { ok: false, error: 'clave-corta' };
    var sal = existente && !clave ? existente.sal : Utilities.getUuid();
    var hash = existente && !clave ? existente.hash : hashClave(sal, clave);
    var valores = [usuario, datos.rol, sedes.join(','), sal, hash, new Date()];
    if (existente) hoja.getRange(existente.fila, 1, 1, valores.length).setValues([valores]);
    else hoja.appendRow(valores);
    return { ok: true };
  });
}

function borrarUsuario(datos, sesion) {
  if (sesion.rol !== 'admin') return { ok: false, error: 'permiso' };
  if (String(datos.usuario || '').toLowerCase() === sesion.usuario.toLowerCase()) return { ok: false, error: 'propio' };
  return conBloqueo(function () {
    var existente = buscarUsuario(String(datos.usuario || ''));
    if (!existente) return { ok: false, error: 'no-existe' };
    obtenerHoja('usuarios').deleteRow(existente.fila);
    return { ok: true };
  });
}

function cambiarClave(datos, sesion) {
  if (sesion.principal) return { ok: false, error: 'clave-propiedades' };
  var nueva = String(datos.nueva || '');
  if (nueva.length < 8) return { ok: false, error: 'clave-corta' };
  if (!verificar(sesion.usuario, String(datos.actual || ''))) return { ok: false, error: 'credenciales' };
  return conBloqueo(function () {
    var fila = buscarUsuario(sesion.usuario);
    var sal = Utilities.getUuid();
    obtenerHoja('usuarios').getRange(fila.fila, 4, 1, 2).setValues([[sal, hashClave(sal, nueva)]]);
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ Clases */

function guardarClase(datos, sesion) {
  var fecha = String(datos.fecha || '');
  if (!esFecha(fecha) || SEDES.indexOf(datos.sede) < 0 || typeof datos.hay_clase !== 'boolean') return { ok: false, error: 'datos' };
  if (sesion.sedes.indexOf(datos.sede) < 0) return { ok: false, error: 'permiso' };
  return conBloqueo(function () {
    var hoja = obtenerHoja('clases');
    var filas = hoja.getDataRange().getValues();
    var fila = -1;
    for (var i = 1; i < filas.length; i++) {
      if (normalizarFecha(filas[i][0]) === fecha && filas[i][1] === datos.sede) { fila = i + 1; break; }
    }
    var valores = [fecha, datos.sede, datos.hay_clase, new Date(), sesion.usuario];
    if (fila > 0) hoja.getRange(fila, 1, 1, valores.length).setValues([valores]);
    else hoja.appendRow(valores);
    return { ok: true };
  });
}

function leerCambios() {
  var desde = fechaRelativa(-7);
  var filas = obtenerHoja('clases').getDataRange().getValues();
  var cambios = [];
  for (var i = 1; i < filas.length; i++) {
    var fecha = normalizarFecha(filas[i][0]);
    if (!fecha || fecha < desde || SEDES.indexOf(filas[i][1]) < 0) continue;
    cambios.push({ fecha: fecha, sede: filas[i][1], hay_clase: filas[i][2] === true });
  }
  return cambios;
}

/* ------------------------------------------------------------------ Eventos */

function guardarEvento(datos, sesion) {
  var ev = datos.evento || {};
  var evento = {
    fecha: String(ev.fecha || ''), inicio: String(ev.inicio || ''), fin: String(ev.fin || ''),
    titulo: texto(ev.titulo, 80), sede: String(ev.sede || ''), lugar: texto(ev.lugar, 120), detalle: texto(ev.detalle, 400),
  };
  if (!esFecha(evento.fecha) || !esHora(evento.inicio) || !esHora(evento.fin) || evento.fin <= evento.inicio) return { ok: false, error: 'datos' };
  if (!evento.titulo || SEDES_EVENTO.indexOf(evento.sede) < 0) return { ok: false, error: 'datos' };
  if (evento.sede === 'otro' && !evento.lugar) return { ok: false, error: 'sin-lugar' };
  if (evento.sede !== 'otro' && sesion.sedes.indexOf(evento.sede) < 0) return { ok: false, error: 'permiso' };
  if (evento.fecha < fechaRelativa(0)) return { ok: false, error: 'pasado' };

  return conBloqueo(function () {
    var hoja = obtenerHoja('eventos');
    var fila = ev.id ? buscarEvento(String(ev.id)) : null;
    if (ev.id && !fila) return { ok: false, error: 'no-existe' };
    if (fila && sesion.rol !== 'admin' && fila.por !== sesion.usuario) return { ok: false, error: 'permiso' };
    var id = fila ? fila.id : Utilities.getUuid();
    var valores = [id, evento.fecha, evento.inicio, evento.fin, evento.titulo, evento.sede, evento.lugar, evento.detalle, new Date(), fila ? fila.por : sesion.usuario];
    if (fila) hoja.getRange(fila.fila, 1, 1, valores.length).setValues([valores]);
    else hoja.appendRow(valores);
    return { ok: true, id: id };
  });
}

function borrarEvento(datos, sesion) {
  return conBloqueo(function () {
    var fila = buscarEvento(String(datos.id || ''));
    if (!fila) return { ok: false, error: 'no-existe' };
    if (sesion.rol !== 'admin' && fila.por !== sesion.usuario) return { ok: false, error: 'permiso' };
    obtenerHoja('eventos').deleteRow(fila.fila);
    return { ok: true };
  });
}

function buscarEvento(id) {
  var filas = obtenerHoja('eventos').getDataRange().getValues();
  for (var i = 1; i < filas.length; i++) {
    if (String(filas[i][0]) === id) return { fila: i + 1, id: id, por: String(filas[i][9]) };
  }
  return null;
}

function leerEventos() {
  var desde = fechaRelativa(-1);
  var filas = obtenerHoja('eventos').getDataRange().getValues();
  var eventos = [];
  for (var i = 1; i < filas.length; i++) {
    var fecha = normalizarFecha(filas[i][1]);
    if (!fecha || fecha < desde) continue;
    eventos.push({
      id: String(filas[i][0]), fecha: fecha, inicio: normalizarHora(filas[i][2]), fin: normalizarHora(filas[i][3]),
      titulo: String(filas[i][4]), sede: String(filas[i][5]), lugar: String(filas[i][6]), detalle: String(filas[i][7]),
      por: String(filas[i][9]),
    });
  }
  eventos.sort(function (a, b) { return (a.fecha + a.inicio).localeCompare(b.fecha + b.inicio); });
  return eventos;
}

/* ------------------------------------------------------------------ Contacto */

function contacto(datos) {
  if (datos.sitio) return { ok: true };   // campo trampa completado: un bot
  var nombre = texto(datos.nombre, 100);
  var email = String(datos.email || '').trim().slice(0, 150);
  var mensaje = texto(datos.mensaje, 3000);
  var sede = texto(datos.sede, 40);
  if (!nombre || !mensaje || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'datos' };

  var cache = CacheService.getScriptCache();
  var enviados = Number(cache.get('mensajes') || 0);
  if (enviados >= MAX_MENSAJES_HORA) return { ok: false, error: 'limite' };
  cache.put('mensajes', String(enviados + 1), 60 * 60);

  obtenerHoja('mensajes').appendRow([new Date(), nombre, email, sede, mensaje]);
  var destino = PropertiesService.getScriptProperties().getProperty('CONTACTO_EMAIL');
  if (destino) {
    MailApp.sendEmail({
      to: destino,
      replyTo: email,
      subject: 'Consulta desde el sitio' + (sede ? ' (' + sede + ')' : '') + ': ' + nombre,
      body: 'Nombre: ' + nombre + '\nEmail: ' + email + '\nSede: ' + (sede || '-') + '\n\n' + mensaje,
    });
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ Utilidades */

function obtenerHoja(nombre) {
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = libro.getSheetByName(nombre);
  if (!hoja) {
    var def = HOJAS[nombre];
    hoja = libro.insertSheet(nombre);
    hoja.appendRow(def.columnas);
    def.texto.forEach(function (col) { hoja.getRange(col + ':' + col).setNumberFormat('@'); });   // fechas y horas como texto
    hoja.setFrozenRows(1);
  }
  return hoja;
}

function conBloqueo(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function texto(valor, max) {
  var t = String(valor == null ? '' : valor).replace(/\s+/g, ' ').trim().slice(0, max);
  return /^[=+\-@]/.test(t) ? "'" + t : t;   // evita que la hoja lo interprete como fórmula
}

function esFecha(f) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  var d = new Date(f + 'T12:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === f;
}
function esHora(h) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(h); }

function fechaRelativa(dias) { return Utilities.formatDate(new Date(Date.now() + dias * 864e5), ZONA, 'yyyy-MM-dd'); }

function normalizarFecha(valor) {
  if (valor instanceof Date) return Utilities.formatDate(valor, ZONA, 'yyyy-MM-dd');
  var t = String(valor || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : '';
}
function normalizarHora(valor) {
  if (valor instanceof Date) return Utilities.formatDate(valor, ZONA, 'HH:mm');
  var t = String(valor || '').trim();
  return esHora(t) ? t : '';
}

function responder(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}
