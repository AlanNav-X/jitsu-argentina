(function () {
  'use strict';

  /* ---------- Menú en pantallas chicas ---------- */
  var boton = document.querySelector('.menu-boton');
  var nav = document.getElementById('nav');
  if (boton && nav) {
    boton.addEventListener('click', function () {
      var abierta = nav.classList.toggle('abierta');
      boton.setAttribute('aria-expanded', abierta ? 'true' : 'false');
      boton.textContent = abierta ? 'Cerrar' : 'Menú';
    });
  }

  /* ---------- Clases: fechas reales, feriados, cambios y eventos del panel ---------- */
  var datosEl = document.getElementById('datos-clases');
  var DATOS = { api: '', sedes: [], feriados: {} };
  try { if (datosEl) DATOS = JSON.parse(datosEl.textContent); } catch (e) { /* sin datos: se usa la grilla fija */ }
  var cambios = {}, horarios = {};   // 'AAAA-MM-DD|sede' -> true / false
  var EVENTOS = [];
  var DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var NOMBRE_SEDE = { otro: 'Otro lugar' };
  DATOS.sedes.forEach(function (s) { NOMBRE_SEDE[s.id] = s.nombre; });

  // Crea un elemento con texto seguro (nunca interpreta HTML de lo que cargan los usuarios)
  function h(tag, props) {
    var el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'texto') el.textContent = props[k];
      else if (k === 'clase') el.className = props[k];
      else if (props[k] !== null && props[k] !== undefined && props[k] !== false) el.setAttribute(k, props[k] === true ? '' : props[k]);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i]);
    return el;
  }
  function mayus(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  // Fecha y hora actuales en Buenos Aires, sin depender de la zona horaria del dispositivo
  function hoyBA() {
    var v = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date()).forEach(function (p) { v[p.type] = p.value; });
    return { fecha: v.year + '-' + v.month + '-' + v.day, minutos: +v.hour * 60 + +v.minute };
  }
  function sumarDias(fecha, n) {
    var d = new Date(fecha + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function diaSemana(fecha) { return new Date(fecha + 'T12:00:00Z').getUTCDay(); }   // 0 = domingo
  function corta(fecha) { return fecha.slice(8, 10) + '/' + fecha.slice(5, 7); }
  function aMinutos(hora) { return +hora.slice(0, 2) * 60 + +hora.slice(3, 5); }
  function lugarEvento(ev) { return ev.sede === 'otro' ? ev.lugar : NOMBRE_SEDE[ev.sede] || ev.lugar; }
  function estado(fecha, sede) {
    var f = DATOS.feriados[fecha];
    var feriado = f && f.sedes.indexOf(sede) >= 0 ? f.nombre : null;
    var cambio = cambios[fecha + '|' + sede];
    return { hay: typeof cambio === 'boolean' ? cambio : !feriado, feriado: feriado, cambio: typeof cambio === 'boolean' };
  }

  var lista = document.querySelector('[data-semana]');
  var tituloSemana = document.querySelector('.semana-cabeza h2');
  function pintarSemana() {
    if (!lista) return;
    try {
      var ahora = hoyBA();
      var dow = diaSemana(ahora.fecha);
      var finDeSemana = dow === 0 || dow === 6;
      // El fin de semana se muestra la semana que viene, salvo que haya un evento ese mismo fin de semana
      var eventoFinde = finDeSemana && EVENTOS.some(function (ev) { return ev.fecha >= ahora.fecha && ev.fecha <= sumarDias(ahora.fecha, dow === 6 ? 1 : 0); });
      var lunes = sumarDias(ahora.fecha, finDeSemana && !eventoFinde ? (dow === 6 ? 2 : 1) : 1 - (dow || 7));
      var domingo = sumarDias(lunes, 6);
      if (tituloSemana) tituloSemana.textContent = finDeSemana && !eventoFinde ? 'La semana que viene en el tatami' : 'Esta semana en el tatami';
      Array.prototype.slice.call(lista.querySelectorAll('li.evento')).forEach(function (n) { n.remove(); });

      var filas = Array.prototype.slice.call(lista.querySelectorAll('li'));
      filas.forEach(function (li) {
        var fecha = sumarDias(lunes, +li.dataset.dia - 1);
        li.dataset.fecha = fecha;
        var est = estado(fecha, li.dataset.sede);
        var hora = li.querySelector('.hora');
        if (!hora.dataset.original) hora.dataset.original = hora.textContent;
        var hmod = horarios[fecha+'|'+li.dataset.sede];
        hora.textContent = hmod ? hmod.join(' a ') : hora.dataset.original;
        var horas = hora.textContent.split(' a ');
        li.dataset.inicio = aMinutos(horas[0]); li.dataset.fin = aMinutos(horas[1]);
        li.dataset.hay = est.hay ? '1' : '';
        var dia = li.querySelector('.dia');
        if (!dia.dataset.nombre) dia.dataset.nombre = dia.textContent;
        dia.textContent = dia.dataset.nombre + ' ' + corta(fecha);
        li.classList.remove('proxima', 'sin-clase');
        Array.prototype.slice.call(li.querySelectorAll('.aviso, .nota-feriado')).forEach(function (n) { n.remove(); });
        if (!est.hay) {
          li.classList.add('sin-clase');
          li.appendChild(h('span', { clase: 'nota-feriado', texto: est.feriado ? 'Feriado: ' + est.feriado + '. No hay clase.' : 'Esta fecha no hay clase.' }));
        } else if (est.feriado) {
          li.appendChild(h('span', { clase: 'nota-feriado', texto: 'Feriado, pero hay clase.' }));
        }
      });

      // Eventos de la semana, en su lugar según la fecha y la hora
      EVENTOS.filter(function (ev) { return ev.fecha >= lunes && ev.fecha <= domingo; }).forEach(function (ev) {
        var li = h('li', { clase: 'evento', 'data-fecha': ev.fecha, 'data-inicio': aMinutos(ev.inicio), 'data-fin': aMinutos(ev.fin), 'data-hay': '1' },
          h('span', { clase: 'etiqueta-evento', texto: 'Fecha especial' }),
          h('span', { clase: 'dia', texto: mayus(DIAS[diaSemana(ev.fecha)]) + ' ' + corta(ev.fecha) }),
          h('span', { clase: 'hora', texto: ev.inicio + ' a ' + ev.fin }),
          h('span', { clase: 'sede', texto: ev.titulo + ', ' + lugarEvento(ev) }));
        var despues = null;
        Array.prototype.slice.call(lista.children).some(function (otra) {
          if (otra.dataset.fecha > ev.fecha || (otra.dataset.fecha === ev.fecha && +otra.dataset.inicio > aMinutos(ev.inicio))) { despues = otra; return true; }
          return false;
        });
        lista.insertBefore(li, despues);
      });

      var proxima = null;
      Array.prototype.slice.call(lista.children).some(function (li) {
        if (!li.dataset.hay) return false;
        var termino = li.dataset.fecha < ahora.fecha || (li.dataset.fecha === ahora.fecha && ahora.minutos >= +li.dataset.fin);
        if (!termino) { proxima = li; return true; }
        return false;
      });
      if (proxima) {
        proxima.classList.add('proxima');
        var enCurso = proxima.dataset.fecha === ahora.fecha && ahora.minutos >= +proxima.dataset.inicio;
        proxima.insertBefore(h('span', {
          clase: 'aviso',
          texto: enCurso ? 'En clase ahora'
            : proxima.dataset.fecha === ahora.fecha ? 'Próxima clase: hoy'
            : proxima.dataset.fecha === sumarDias(ahora.fecha, 1) ? 'Próxima clase: mañana' : 'Próxima clase',
        }), proxima.firstChild);
      }
    } catch (e) { /* sin Intl: la grilla queda completa igual */ }
  }

  // Próximas fechas especiales en la portada
  var seccionEventos = document.getElementById('eventos');
  function pintarEventos() {
    if (!seccionEventos) return;
    var hoy = hoyBA().fecha;
    var proximos = EVENTOS.filter(function (ev) { return ev.fecha >= hoy; }).slice(0, 6);
    var cont = seccionEventos.querySelector('.eventos-lista');
    cont.textContent = '';
    proximos.forEach(function (ev) {
      cont.appendChild(h('li', { clase: 'evento-tarjeta' },
        h('div', { clase: 'evento-fecha', 'aria-hidden': 'true' },
          h('span', { clase: 'evento-dia-semana', texto: DIAS[diaSemana(ev.fecha)].slice(0, 3) }),
          h('span', { clase: 'evento-numero', texto: String(+ev.fecha.slice(8, 10)) }),
          h('span', { clase: 'evento-mes', texto: MESES[+ev.fecha.slice(5, 7) - 1] })),
        h('div', { clase: 'evento-cuerpo' },
          h('h3', { texto: ev.titulo }),
          h('p', { clase: 'evento-cuando', texto: mayus(DIAS[diaSemana(ev.fecha)]) + ' ' + +ev.fecha.slice(8, 10) + ' de ' + MESES[+ev.fecha.slice(5, 7) - 1] + ', de ' + ev.inicio + ' a ' + ev.fin }),
          h('p', { clase: 'evento-lugar', texto: lugarEvento(ev) }),
          ev.detalle ? h('p', { clase: 'evento-detalle', texto: ev.detalle }) : null)));
    });
    seccionEventos.hidden = !proximos.length;
  }

  pintarSemana();

  function api(metodo, cuerpo) {
    var opciones = { method: metodo, redirect: 'follow' };
    var url = DATOS.api;
    if (metodo === 'GET') url += (url.indexOf('?') < 0 ? '?' : '&') + 'accion=leer';
    else { opciones.body = JSON.stringify(cuerpo); opciones.headers = { 'Content-Type': 'text/plain;charset=utf-8' }; }
    return fetch(url, opciones).then(function (r) {
      return r.json();
    });
  }
  function cargarDatos() {
    if (!DATOS.api) return Promise.resolve();
    return api('GET').then(function (r) {
      if (!r.ok) return;
      cambios = {}; horarios = {};
      (r.cambios || []).forEach(function (c) { var key = c.fecha + '|' + c.sede; cambios[key] = c.hay_clase; if (c.inicio && c.fin) horarios[key] = [c.inicio,c.fin]; });
      EVENTOS = r.eventos || [];
      if (Array.isArray(r.clases)) {
        DATOS.sedes.forEach(function(s){s.clases=r.clases.filter(function(c){return c.venue_id===s.id;}).map(function(c){return [c.weekday,c.starts,c.ends,c.id];});});
        document.querySelectorAll('[data-horarios-sede]').forEach(function(card){
          var sede=DATOS.sedes.find(function(s){return s.id===card.dataset.horariosSede;});
          if(!sede)return;
          card.querySelectorAll('.dias li').forEach(function(li,i){
            var c=sede.clases.find(function(c){return c[0]===i+1;});
            if(c){var el=li.querySelector('.h');el.textContent=c[1];el.appendChild(h('small',{texto:'a '+c[2]}));}
          });
        });
        if(lista) Array.from(lista.querySelectorAll('li[data-sede]')).forEach(function(li){
          var sede=DATOS.sedes.find(function(s){return s.id===li.dataset.sede;});
          var c=sede&&sede.clases.find(function(c){return c[0]===+li.dataset.dia;});
          if(c){li.querySelector('.hora').dataset.original=c[1]+' a '+c[2];}
        });
      }
      pintarSemana();
      pintarEventos();
    }).catch(function () { /* sin conexión: quedan los feriados oficiales */ });
  }
  cargarDatos();

  /* ---------- Panel (sensei y administrador) ---------- */
  var panel = document.getElementById('panel-admin');
  if (panel) {
    var $ = function (id) { return document.getElementById(id); };
    var formIngreso = $('panel-ingreso');
    var estadoIngreso = $('panel-estado-ingreso');
    var app = $('panel-app');
    var estadoPanel = $('panel-estado');
    var CLAVE_SESION = 'jja-panel-sesion';
    var sesion = null;   // { token, usuario, rol, sedes, principal }
    try { sesion = JSON.parse(sessionStorage.getItem(CLAVE_SESION)); } catch (e) { sesion = null; }
    var guardarSesion = function (s) {
      sesion = s;
      try { if (s) sessionStorage.setItem(CLAVE_SESION, JSON.stringify(s)); else sessionStorage.removeItem(CLAVE_SESION); } catch (e) { /* sin almacenamiento: dura mientras la página esté abierta */ }
    };
    var avisar = function (el, texto, error) { el.textContent = texto; el.hidden = !texto; el.classList.toggle('error', !!error); };
    var ERRORES = {
      credenciales: 'Usuario o contraseña incorrectos.',
      bloqueado: 'Demasiados intentos fallidos. Esperá 15 minutos y volvé a probar.',
      'sin-configurar': 'El servidor todavía no tiene el administrador configurado.',
      permiso: 'Tu usuario no tiene permiso para hacer eso.',
      datos: 'Revisá los datos: falta algo o hay un valor inválido.',
      'sin-lugar': 'Indicá el lugar del evento.',
      pasado: 'La fecha ya pasó.',
      'clave-corta': 'La contraseña tiene que tener al menos 12 caracteres.',
      'usuario-invalido': 'El usuario solo puede tener de 3 a 30 letras, números, puntos o guiones.',
      'usuario-reservado': 'Ese nombre de usuario está reservado.',
      'sin-sedes': 'Elegí al menos una sede.',
      propio: 'No podés borrar tu propio usuario.',
      'no-existe': 'Ya no existe: puede que otra persona lo haya borrado.',
      'clave-propiedades': 'La contraseña del administrador principal se cambia desde Cloudflare.',
    };
    var SIN_CONEXION = 'No hay conexión con el servidor. Revisá tu conexión y probá de nuevo.';
    // Llama al servidor con la sesión; si venció, vuelve al ingreso
    var pedir = function (datos) {
      datos.token = sesion && sesion.token;
      return api('POST', datos).then(function (r) {
        if (!r.ok && r.error === 'sesion') { guardarSesion(null); mostrarIngreso('La sesión venció. Volvé a ingresar.'); throw new Error('sesion'); }
        return r;
      });
    };
    var fallo = function (e) { if (e && e.message !== 'sesion') avisar(estadoPanel, SIN_CONEXION, true); };
    var resultado = function (r, exito) {
      if (r.ok) { avisar(estadoPanel, exito); return true; }
      avisar(estadoPanel, ERRORES[r.error] || 'No se pudo guardar. Probá de nuevo.', true);
      return false;
    };

    function mostrarIngreso(mensaje) {
      app.hidden = true;
      formIngreso.hidden = false;
      avisar(estadoIngreso, mensaje || '', !!mensaje);
    }
    function mostrarApp() {
      formIngreso.hidden = true;
      app.hidden = false;
      avisar(estadoPanel, '');
      $('panel-quien').textContent = sesion.usuario + (sesion.rol === 'admin' ? ' (administrador)' : ' (sensei: ' + sesion.sedes.map(function (s) { return NOMBRE_SEDE[s].replace('Sede ', ''); }).join(', ') + ')');
      $('pt-usuarios').hidden = sesion.rol !== 'admin';
      $('pt-mensajes').hidden = sesion.rol !== 'admin';
      $('cuenta-principal').hidden = !sesion.principal;
      $('form-clave').hidden = !!sesion.principal;
      var sel = $('ev-sede');
      sel.textContent = '';
      sesion.sedes.forEach(function (s) { sel.appendChild(h('option', { value: s, texto: NOMBRE_SEDE[s] })); });
      sel.appendChild(h('option', { value: 'otro', texto: 'Otro lugar' }));
      $('ev-fecha').min = hoyBA().fecha;
      cancelarEvento();
      cambiarPestana('clases');
      armarClases();
    }
    function abrir() {
      if (!DATOS.api) mostrarIngreso('El panel todavía no está conectado al servidor.');
      else if (sesion && sesion.token) {
        mostrarApp();
        pedir({ accion: 'sesion' }).then(function (r) {
          if (r.ok) { sesion.rol = r.rol; sesion.sedes = r.sedes; guardarSesion(sesion); mostrarApp(); }
        }).catch(function () {});
        cargarDatos().then(function () { if (sesion) { armarClases(); armarEventos(); } });
      } else mostrarIngreso('');
      if (typeof panel.showModal === 'function') panel.showModal(); else panel.setAttribute('open', '');
      var primero = formIngreso.hidden ? panel.querySelector('[role="tab"][aria-selected="true"]') : $('p-usuario');
      if (primero) primero.focus();
    }
    var cerrar = function () { if (typeof panel.close === 'function') panel.close(); else panel.removeAttribute('open'); };
    Array.prototype.slice.call(document.querySelectorAll('[data-abrir-panel]')).forEach(function (b) {
      b.addEventListener('click', function (e) { e.preventDefault(); abrir(); });
    });
    panel.querySelector('[data-cerrar]').addEventListener('click', cerrar);
    panel.addEventListener('click', function (e) { if (e.target === panel) cerrar(); });

    formIngreso.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!DATOS.api) { mostrarIngreso('El panel todavía no está conectado al servidor.'); return; }
      var boton = formIngreso.querySelector('button[type="submit"]');
      boton.disabled = true;
      avisar(estadoIngreso, 'Ingresando…');
      api('POST', { accion: 'ingresar', usuario: formIngreso.elements.usuario.value.trim(), clave: formIngreso.elements.clave.value })
        .then(function (r) {
          if (!r.ok) { mostrarIngreso(ERRORES[r.error] || 'No se pudo ingresar.'); return; }
          guardarSesion({ token: r.token, usuario: r.usuario, rol: r.rol, sedes: r.sedes, principal: r.principal });
          formIngreso.reset();
          return cargarDatos().then(function () { mostrarApp(); armarEventos(); });
        })
        .catch(function () { mostrarIngreso(SIN_CONEXION); })
        .then(function () { boton.disabled = false; });
    });
    $('panel-salir').addEventListener('click', function () { pedir({accion:'salir'}).catch(function(){}); guardarSesion(null); mostrarIngreso(''); $('p-usuario').focus(); });

    // Pestañas (flechas izquierda y derecha para moverse entre ellas)
    var pestanas = Array.prototype.slice.call(panel.querySelectorAll('[role="tab"]'));
    function cambiarPestana(id) {
      pestanas.forEach(function (t) {
        var activa = t.id === 'pt-' + id;
        t.setAttribute('aria-selected', String(activa));
        t.tabIndex = activa ? 0 : -1;
        $(t.getAttribute('aria-controls')).hidden = !activa;
      });
      avisar(estadoPanel, '');
      if (id === 'eventos') armarEventos();
      if (id === 'usuarios') cargarUsuarios();
      if (id === 'mensajes') {
        var ul = $('panel-mensajes'); ul.textContent = 'Cargando…';
        pedir({accion:'mensajes_listar'}).then(function(r){
          ul.textContent = '';
          if (!r.ok) { resultado(r); return; }
          if (!r.mensajes.length) ul.textContent = 'Todavía no hay consultas.';
          r.mensajes.forEach(function(m){ul.appendChild(h('li',null,h('div',{clase:'panel-fecha'},
            h('strong',{texto:m.name+' · '+m.email}),h('span',{texto:m.venue+' · '+new Date(m.created_at*1000).toLocaleString('es-AR')}),
            h('p',{texto:m.message}),h('span',{texto:m.notification_status==='sent'?'Aviso enviado':'Aviso pendiente'}))));});
        }).catch(fallo);
      }
    }
    pestanas.forEach(function (t) {
      t.addEventListener('click', function () { cambiarPestana(t.id.slice(3)); });
      t.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var visibles = pestanas.filter(function (x) { return !x.hidden; });
        var i = visibles.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1);
        var destino = visibles[(i + visibles.length) % visibles.length];
        cambiarPestana(destino.id.slice(3));
        destino.focus();
      });
    });

    // Botón de borrar en dos pasos: el primer toque pide confirmación
    function confirmar(b, accion) {
      if (b.dataset.confirmar) { accion(); return; }
      b.dataset.confirmar = '1';
      var original = b.textContent;
      b.textContent = 'Tocá de nuevo para borrar';
      setTimeout(function () { delete b.dataset.confirmar; b.textContent = original; }, 4000);
    }

    /* Clases: las sedes del usuario, próximas cuatro semanas */
    function armarClases() {
      var cont = $('panel-lista');
      cont.textContent = '';
      var hoy = hoyBA().fecha;
      var dowHoy = diaSemana(hoy) || 7;
      var semana = -1, ul = null;
      for (var i = 0; i < 28; i++) {
        var fecha = sumarDias(hoy, i);
        var dow = diaSemana(fecha) || 7;
        var semanaActual = Math.floor((i + dowHoy - 1) / 7);
        DATOS.sedes.forEach(function (s) {
          if (sesion.sedes.indexOf(s.id) < 0) return;
          s.clases.forEach(function (c) {
            if (c[0] !== dow) return;
            if (semanaActual !== semana) {
              semana = semanaActual;
              cont.appendChild(h('h3', { texto: semana === 0 ? 'Esta semana' : 'Semana del ' + corta(sumarDias(fecha, 1 - dow)) }));
              ul = cont.appendChild(h('ul', { clase: 'panel-semana' }));
            }
            var est = estado(fecha, s.id);
            var nombreDia = mayus(DIAS[diaSemana(fecha)]) + ' ' + corta(fecha);
            var horario = horarios[fecha+'|'+s.id] || [c[1],c[2]];
            ul.appendChild(h('li', { clase: est.hay ? '' : 'sin-clase' },
              h('div', { clase: 'panel-fecha' },
                h('strong', { texto: nombreDia }),
                h('span', { texto: s.nombre + ', ' + horario[0] + ' a ' + horario[1] }),
                est.feriado ? h('span', { clase: 'nota-feriado', texto: 'Feriado: ' + est.feriado }) : null),
              h('button', { type: 'button', clase: 'interruptor', role: 'switch', 'aria-checked': String(est.hay), 'data-fecha': fecha, 'data-sede': s.id, 'aria-label': 'Hay clase el ' + nombreDia + ' en ' + s.nombre },
                h('span', { clase: 'interruptor-texto', texto: est.hay ? 'Hay clase' : 'Sin clase' })),
              h('div',{clase:'panel-botones'},h('label',{texto:'Desde'},h('input',{type:'time',value:horario[0],'data-hora-inicio':true,'aria-label':'Hora de inicio'})),
                h('label',{texto:'Hasta'},h('input',{type:'time',value:horario[1],'data-hora-fin':true,'aria-label':'Hora de fin'})),
                h('button',{type:'button',clase:'enlace','data-reprogramar':true,'data-fecha':fecha,'data-sede':s.id,texto:'Cambiar ese día'}),
                c[3] ? h('button',{type:'button',clase:'enlace','data-semanal':c[3],texto:'Cambiar todas las semanas'}) : null)));
          });
        });
      }
    }
    $('panel-lista').addEventListener('click', function (e) {
      var semanal = e.target.closest('[data-semanal]');
      var reprogramar = semanal || e.target.closest('[data-reprogramar]');
      if (reprogramar) {
        var row = reprogramar.closest('li'), inicio = row.querySelector('[data-hora-inicio]').value, fin = row.querySelector('[data-hora-fin]').value;
        if (!inicio || !fin || inicio >= fin) { avisar(estadoPanel,'Revisá las horas.',true); return; }
        if(semanal && !window.confirm('¿Cambiar el horario habitual de esta clase para todas las semanas? Las excepciones por fecha se mantienen.'))return;
        reprogramar.disabled = true;
        pedir(semanal ? {accion:'horario_semanal',id:semanal.dataset.semanal,inicio:inicio,fin:fin} : {accion:'guardar',fecha:reprogramar.dataset.fecha,sede:reprogramar.dataset.sede,hay_clase:true,inicio:inicio,fin:fin})
          .then(function(r){if(resultado(r,'Horario actualizado.'))return cargarDatos().then(armarClases);})
          .catch(fallo).finally(function(){reprogramar.disabled=false;});
        return;
      }
      var b = e.target.closest('.interruptor');
      if (!b || b.disabled) return;
      var nuevo = b.getAttribute('aria-checked') !== 'true';
      var fila = b.closest('li');
      var pintar = function (valor) {
        b.setAttribute('aria-checked', String(valor));
        b.querySelector('.interruptor-texto').textContent = valor ? 'Hay clase' : 'Sin clase';
        fila.classList.toggle('sin-clase', !valor);
      };
      pintar(nuevo);
      b.disabled = true;
      avisar(estadoPanel, 'Guardando…');
      pedir({ accion: 'guardar', fecha: b.dataset.fecha, sede: b.dataset.sede, hay_clase: nuevo })
        .then(function (r) {
          if (resultado(r, 'Guardado: ' + NOMBRE_SEDE[b.dataset.sede] + ', ' + corta(b.dataset.fecha) + (nuevo ? ', hay clase.' : ', sin clase.'))) {
            return cargarDatos().then(armarClases);
          } else pintar(!nuevo);
        })
        .catch(function (e) { pintar(!nuevo); fallo(e); })
        .then(function () { b.disabled = false; });
    });

    /* Eventos */
    var formEvento = $('form-evento');
    var editando = null;
    $('ev-sede').addEventListener('change', function () {
      var otro = this.value === 'otro';
      $('ev-lugar-campo').hidden = !otro;
      $('ev-lugar').required = otro;
    });
    function cancelarEvento() {
      editando = null;
      formEvento.reset();
      $('ev-lugar-campo').hidden = true;
      $('ev-lugar').required = false;
      $('ev-titulo-form').textContent = 'Nuevo evento';
      $('ev-enviar').textContent = 'Publicar evento';
      $('ev-cancelar').hidden = true;
    }
    $('ev-cancelar').addEventListener('click', cancelarEvento);
    function armarEventos() {
      var ul = $('panel-eventos');
      ul.textContent = '';
      var hoy = hoyBA().fecha;
      var lista = EVENTOS.filter(function (ev) { return ev.fecha >= hoy; });
      if (!lista.length) { ul.appendChild(h('li', { clase: 'panel-vacio', texto: 'Todavía no hay eventos. Cargá el primero con el formulario de arriba.' })); return; }
      lista.forEach(function (ev) {
        var propio = sesion.rol === 'admin' || ev.por === sesion.usuario;
        ul.appendChild(h('li', null,
          h('div', { clase: 'panel-fecha' },
            h('strong', { texto: ev.titulo }),
            h('span', { texto: mayus(DIAS[diaSemana(ev.fecha)]) + ' ' + corta(ev.fecha) + ', ' + ev.inicio + ' a ' + ev.fin }),
            h('span', { texto: lugarEvento(ev) + (ev.por ? '. Cargado por ' + ev.por + '.' : '') })),
          propio ? h('div', { clase: 'panel-botones' },
            h('button', { type: 'button', clase: 'enlace', 'data-editar': ev.id, texto: 'Editar' }),
            h('button', { type: 'button', clase: 'enlace peligro', 'data-borrar': ev.id, texto: 'Borrar' })) : null));
      });
    }
    $('panel-eventos').addEventListener('click', function (e) {
      var editar = e.target.closest('[data-editar]');
      var borrar = e.target.closest('[data-borrar]');
      if (editar) {
        var ev = EVENTOS.filter(function (x) { return x.id === editar.dataset.editar; })[0];
        if (!ev) return;
        editando = ev.id;
        ['titulo', 'fecha', 'inicio', 'fin', 'lugar', 'detalle'].forEach(function (k) { formEvento.elements[k].value = ev[k] || ''; });
        var sel = $('ev-sede');
        if (!sel.querySelector('option[value="' + ev.sede + '"]')) sel.appendChild(h('option', { value: ev.sede, texto: NOMBRE_SEDE[ev.sede] }));
        sel.value = ev.sede;
        sel.dispatchEvent(new Event('change'));
        $('ev-titulo-form').textContent = 'Editar evento';
        $('ev-enviar').textContent = 'Guardar cambios';
        $('ev-cancelar').hidden = false;
        $('ev-titulo').focus();
      }
      if (borrar) confirmar(borrar, function () {
        borrar.disabled = true;
        pedir({ accion: 'evento_borrar', id: borrar.dataset.borrar }).then(function (r) {
          if (resultado(r, 'Evento borrado.')) return cargarDatos().then(armarEventos);
          borrar.disabled = false;
        }).catch(fallo);
      });
    });
    formEvento.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = formEvento.elements;
      if (f.fin.value <= f.inicio.value) { avisar(estadoPanel, 'La hora de fin tiene que ser posterior a la de inicio.', true); f.fin.focus(); return; }
      var evento = { id: editando, titulo: f.titulo.value.trim(), fecha: f.fecha.value, inicio: f.inicio.value, fin: f.fin.value, sede: f.sede.value, lugar: f.sede.value === 'otro' ? f.lugar.value.trim() : '', detalle: f.detalle.value.trim() };
      var boton = $('ev-enviar');
      boton.disabled = true;
      avisar(estadoPanel, 'Guardando…');
      pedir({ accion: 'evento_guardar', evento: evento }).then(function (r) {
        if (resultado(r, editando ? 'Evento actualizado. Ya se ve en el sitio.' : 'Evento publicado. Ya se ve en el sitio.')) {
          cancelarEvento();
          return cargarDatos().then(armarEventos);
        }
      }).catch(fallo).then(function () { boton.disabled = false; });
    });

    /* Usuarios (solo administrador) */
    var formUsuario = $('form-usuario');
    var usuarios = [];
    var actualizarSedesUsuario = function () { $('us-sedes').hidden = formUsuario.elements.rol.value === 'admin'; };
    formUsuario.elements.rol.addEventListener('change', actualizarSedesUsuario);
    function cancelarUsuario() {
      formUsuario.reset();
      formUsuario.elements.usuario.readOnly = false;
      formUsuario.elements.clave.required = true;
      $('us-titulo-form').textContent = 'Nuevo usuario';
      $('us-enviar').textContent = 'Crear usuario';
      $('us-clave-ayuda').textContent = 'Mínimo 12 caracteres. Pasásela a la persona por un medio privado.';
      $('us-cancelar').hidden = true;
      actualizarSedesUsuario();
    }
    $('us-cancelar').addEventListener('click', cancelarUsuario);
    function cargarUsuarios() {
      cancelarUsuario();
      var ul = $('panel-usuarios');
      ul.textContent = '';
      ul.appendChild(h('li', { clase: 'panel-vacio', texto: 'Cargando usuarios…' }));
      pedir({ accion: 'usuarios_listar' }).then(function (r) {
        ul.textContent = '';
        if (!r.ok) { resultado(r); return; }
        usuarios = r.usuarios;
        if (!usuarios.length) ul.appendChild(h('li', { clase: 'panel-vacio', texto: 'Todavía no hay usuarios. Creá uno para cada sensei con el formulario de abajo.' }));
        usuarios.forEach(function (u) {
          ul.appendChild(h('li', null,
            h('div', { clase: 'panel-fecha' },
              h('strong', { texto: u.usuario }),
              h('span', { texto: u.rol === 'admin' ? 'Administrador' : 'Sensei: ' + u.sedes.map(function (s) { return NOMBRE_SEDE[s] || s; }).join(', ') })),
            h('div', { clase: 'panel-botones' },
              h('button', { type: 'button', clase: 'enlace', 'data-editar-usuario': u.usuario, texto: 'Editar' }),
              u.usuario === sesion.usuario ? null : h('button', { type: 'button', clase: 'enlace peligro', 'data-borrar-usuario': u.usuario, texto: 'Borrar' }))));
        });
      }).catch(function (e) { ul.textContent = ''; fallo(e); });
    }
    $('panel-usuarios').addEventListener('click', function (e) {
      var editar = e.target.closest('[data-editar-usuario]');
      var borrar = e.target.closest('[data-borrar-usuario]');
      if (editar) {
        var u = usuarios.filter(function (x) { return x.usuario === editar.dataset.editarUsuario; })[0];
        formUsuario.elements.usuario.value = u.usuario;
        formUsuario.elements.usuario.readOnly = true;
        formUsuario.elements.clave.value = '';
        formUsuario.elements.clave.required = false;
        formUsuario.elements.rol.value = u.rol;
        Array.prototype.slice.call(formUsuario.querySelectorAll('[name="sedes"]')).forEach(function (c) { c.checked = u.sedes.indexOf(c.value) >= 0; });
        actualizarSedesUsuario();
        $('us-titulo-form').textContent = 'Editar ' + u.usuario;
        $('us-enviar').textContent = 'Guardar cambios';
        $('us-clave-ayuda').textContent = 'Dejala vacía para no cambiarla, o escribí una nueva para restablecerla.';
        $('us-cancelar').hidden = false;
        formUsuario.elements.rol.focus();
      }
      if (borrar) confirmar(borrar, function () {
        borrar.disabled = true;
        pedir({ accion: 'usuario_borrar', usuario: borrar.dataset.borrarUsuario }).then(function (r) {
          if (resultado(r, 'Usuario borrado.')) cargarUsuarios(); else borrar.disabled = false;
        }).catch(fallo);
      });
    });
    formUsuario.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = formUsuario.elements;
      var sedes = Array.prototype.slice.call(formUsuario.querySelectorAll('[name="sedes"]:checked')).map(function (c) { return c.value; });
      if (f.rol.value === 'sensei' && !sedes.length) { avisar(estadoPanel, ERRORES['sin-sedes'], true); return; }
      var editandoUsuario = f.usuario.readOnly;
      var boton = $('us-enviar');
      boton.disabled = true;
      avisar(estadoPanel, 'Guardando…');
      pedir({ accion: 'usuario_guardar', usuario: f.usuario.value.trim(), clave: f.clave.value, rol: f.rol.value, sedes: sedes }).then(function (r) {
        if (resultado(r, editandoUsuario ? 'Usuario actualizado.' : 'Usuario creado. Ya puede ingresar con su contraseña.')) cargarUsuarios();
      }).catch(fallo).then(function () { boton.disabled = false; });
    });

    /* Mi cuenta */
    $('form-clave').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = this.elements;
      if (f.nueva.value !== f.repetir.value) { avisar(estadoPanel, 'Las dos contraseñas nuevas no coinciden.', true); f.repetir.focus(); return; }
      var form = this;
      pedir({ accion: 'clave_cambiar', actual: f.actual.value, nueva: f.nueva.value }).then(function (r) {
        if (resultado(r, 'Contraseña cambiada.')) form.reset();
      }).catch(fallo);
    });
  }

  /* ---------- Índice: marca la sección que se está leyendo ---------- */
  var enlaces = Array.prototype.slice.call(document.querySelectorAll('.indice a[href^="#"]'));
  if (enlaces.length && !document.querySelector('[data-kyus]') && 'IntersectionObserver' in window) {
    var porId = {};
    enlaces.forEach(function (a) { porId[a.getAttribute('href').slice(1)] = a; });
    var visibles = {};
    var espia = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) { visibles[e.target.id] = e.isIntersecting; });
      var primero = null;
      enlaces.forEach(function (a) { var id = a.getAttribute('href').slice(1); if (!primero && visibles[id]) primero = id; });
      if (primero) enlaces.forEach(function (a) { a.classList.toggle('activa', a === porId[primero]); });
    }, { rootMargin: '-80px 0px -55% 0px' });
    Object.keys(porId).forEach(function (id) { var el = document.getElementById(id); if (el) espia.observe(el); });
  }

  var sinMovimiento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Página de grados: el índice marca el kyu en pantalla ---------- */
  var listaKyus = document.querySelector('[data-kyus]');
  if (listaKyus) {
    var kyus = Array.prototype.slice.call(listaKyus.querySelectorAll('.grado[data-kyu]'));
    var indiceKyu = Array.prototype.slice.call(document.querySelectorAll('.indice a[href^="#kyu-"]'));
    var marcarKyu = function (kyu) {
      indiceKyu.forEach(function (a) { a.classList.toggle('activa', a.getAttribute('href') === '#kyu-' + kyu); });
    };
    marcarKyu(kyus[0].dataset.kyu);
    if ('IntersectionObserver' in window) {
      var enPantalla = {};
      var vigia = new IntersectionObserver(function (entradas) {
        entradas.forEach(function (e) { enPantalla[e.target.dataset.kyu] = e.isIntersecting; });
        for (var i = 0; i < kyus.length; i++) {
          if (enPantalla[kyus[i].dataset.kyu]) { marcarKyu(kyus[i].dataset.kyu); break; }
        }
      }, { rootMargin: '-35% 0px -60% 0px' });
      kyus.forEach(function (k) { vigia.observe(k); });
    }
    // Al tocar un kyu del índice, marcarlo enseguida (el scroll lo confirma)
    indiceKyu.forEach(function (a) {
      a.addEventListener('click', function () { marcarKyu(a.getAttribute('href').replace(/.*#kyu-/, '')); });
    });
  }

  /* ---------- Mons: panel a la derecha del kyu ---------- */
  Array.prototype.slice.call(document.querySelectorAll('.mons-boton')).forEach(function (b) {
    var panel = document.getElementById(b.getAttribute('aria-controls'));
    if (!panel) return;
    b.addEventListener('click', function () {
      var abrir = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(abrir));
      panel.hidden = !abrir;
    });
  });

  /* ---------- Carrusel de cinturones (portada) ---------- */
  var carrusel = document.querySelector('[data-carrusel]');
  if (carrusel) {
    var pista = carrusel.querySelector('.carrusel-pista');
    var diapos = Array.prototype.slice.call(pista.querySelectorAll('.diapo'));
    var puntos = Array.prototype.slice.call(carrusel.querySelectorAll('[data-ir]'));
    var anterior = carrusel.querySelector('[data-paso="-1"]');
    var siguiente = carrusel.querySelector('[data-paso="1"]');
    var actual = -1;
    var mostrar = function (i) {
      if (i === actual) return;
      actual = i;
      puntos.forEach(function (p, j) { if (j === i) p.setAttribute('aria-current', 'true'); else p.removeAttribute('aria-current'); });
      diapos.forEach(function (d, j) {
        d.setAttribute('aria-hidden', String(j !== i));
        Array.prototype.slice.call(d.querySelectorAll('a, .glosa')).forEach(function (a) { a.tabIndex = j === i ? 0 : -1; });
      });
      anterior.disabled = i === 0;
      siguiente.disabled = i === diapos.length - 1;
      var d = diapos[i];
      d.classList.remove('anudar'); void d.offsetWidth; d.classList.add('anudar');
    };
    var ir = function (i) {
      i = Math.max(0, Math.min(diapos.length - 1, i));
      pista.scrollTo({ left: diapos[i].offsetLeft - pista.offsetLeft, behavior: sinMovimiento ? 'auto' : 'smooth' });
      mostrar(i);
    };
    var esperando = false;
    pista.addEventListener('scroll', function () {
      if (esperando) return;
      esperando = true;
      requestAnimationFrame(function () {
        esperando = false;
        mostrar(Math.round(pista.scrollLeft / pista.clientWidth));
      });
    }, { passive: true });
    anterior.addEventListener('click', function () { ir(actual - 1); });
    siguiente.addEventListener('click', function () { ir(actual + 1); });
    puntos.forEach(function (p, j) { p.addEventListener('click', function () { ir(j); }); });
    carrusel.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); ir(actual + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); ir(actual - 1); }
      else if (e.key === 'Home') { e.preventDefault(); ir(0); }
      else if (e.key === 'End') { e.preventDefault(); ir(diapos.length - 1); }
    });
    mostrar(0);
  }

  /* ---------- Kanji que se dibujan al entrar en pantalla ---------- */
  var porDibujar = Array.prototype.slice.call(document.querySelectorAll('[data-dibujar]'));
  if (porDibujar.length) {
    var dibujar = function (el) {
      Array.prototype.slice.call(el.querySelectorAll('.en-espera')).forEach(function (k) { k.classList.remove('en-espera'); });
    };
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entradas) {
        entradas.forEach(function (e) { if (e.isIntersecting) { dibujar(e.target); obs.unobserve(e.target); } });
      }, { threshold: 0.35 });
      porDibujar.forEach(function (el) { obs.observe(el); });
    } else {
      porDibujar.forEach(dibujar);
    }
  }

  /* ---------- Aclaraciones subrayadas: se abren al tocar (o con Enter) y se cierran al tocar afuera ---------- */
  var glosas = Array.prototype.slice.call(document.querySelectorAll('.glosa'));
  var cerrarGlosas = function (salvo) { glosas.forEach(function (x) { if (x !== salvo) x.classList.remove('abierta'); }); };
  glosas.forEach(function (gl) {
    gl.setAttribute('role', 'button');
    gl.setAttribute('aria-label', gl.textContent + ': ' + gl.getAttribute('data-def'));
    var alternar = function (e) {
      e.preventDefault();
      e.stopPropagation();
      cerrarGlosas(gl);
      gl.classList.toggle('abierta');
    };
    gl.addEventListener('click', alternar);
    gl.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') alternar(e); });
  });

  /* ---------- Barra de WhatsApp: elegir sede ---------- */
  var barraWa = document.querySelector('.barra-wa');
  document.addEventListener('click', function (e) {
    cerrarGlosas(null);
    if (barraWa && barraWa.open && !barraWa.contains(e.target)) barraWa.open = false;
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    cerrarGlosas(null);
    if (barraWa) barraWa.open = false;
  });

  /* ---------- Formulario de contacto: lo recibe el servidor del sitio y lo reenvía por mail ---------- */
  var form = document.getElementById('form-contacto');
  if (form) {
    var estadoForm = document.getElementById('form-estado');
    var enviar = form.querySelector('button[type="submit"]');
    var WHATSAPPS = 'Caballito +54 11 3059-4142, Ramos Mejía +54 9 11 6378-1362';
    var mostrar = function (texto, error) { estadoForm.className = 'estado' + (error ? ' error' : ''); estadoForm.textContent = texto; estadoForm.hidden = false; };
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!DATOS.api) { mostrar('El formulario no está disponible en este momento. Escribinos por WhatsApp: ' + WHATSAPPS + '.', true); return; }
      enviar.disabled = true;
      enviar.textContent = 'Enviando…';
      estadoForm.hidden = true;
      api('POST', {
        accion: 'contacto',
        nombre: form.elements.nombre.value.trim(),
        email: form.elements.email.value.trim(),
        mensaje: form.elements.mensaje.value.trim(),
        sede: form.elements.sede ? form.elements.sede.value : '',
        sitio: form.elements.sitio.value,
      }).then(function (r) {
        if (r.ok) { mostrar('Mensaje enviado. Te respondemos al email que dejaste.'); form.reset(); }
        else if (r.error === 'datos') mostrar('Revisá el nombre, el email y el mensaje.', true);
        else mostrar('El mensaje no salió. Probá más tarde o escribinos por WhatsApp: ' + WHATSAPPS + '.', true);
      }).catch(function () {
        mostrar('El mensaje no salió. Revisá tu conexión y probá de nuevo, o escribinos por WhatsApp: ' + WHATSAPPS + '.', true);
      }).then(function () {
        enviar.disabled = false;
        enviar.textContent = 'Enviar mensaje';
      });
    });
  }
})();

