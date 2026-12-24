/* ============================================================
   CONFIGURACIÓN — edita aquí
   ============================================================ */
window.APP_CONFIG = {
  APP_NAME: 'Cinema Hub',

  // Reproductor propio (controles: play/pausa, barra de progreso, +-10 s, volumen, pantalla completa, y su icono de carga).
  //   true  = activado.
  //   false = desactivado: el PANEL de reproducción se mantiene igual (flecha atrás, clasificación, título, botón refrescar)
  //           y el video externo se muestra incrustado tal cual, SIN controles propios ni icono de carga propio
  //           (así no se duplican con los del reproductor que trae la URL externa).
  PLAYER_ENABLED: false,

  // Pega aquí tu API Key v3 (32 caracteres) o tu "Read Access Token" v4 (empieza con eyJ...)
  TMDB_AUTH: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJmZTQ2NGFmMjJmYTZhNTcxOWI5YWU2ZjUzZDc2ZTViZCIsIm5iZiI6MTc5NDI1MTM0Ny40Nywic3ViIjoiNmFmMjFhNTNlZTQyMTJkZDIyZjhmYzdjIiwic2NvcGVzIjpbImFwaV9yZWFkIl0sInZlcnNpb24iOjF9.ljq_c5qny8SMmGewfQC4km1G_dL9AgPKBF6ER6kQsBs',

  // Se usa solo cuando no hay dato en español MX, español ES ni inglés: no se muestra nada.
  // Países para la clasificación por edad, en orden de prioridad.
  CERT_COUNTRIES: ['MX', 'ES', 'US'],

  // Permite usar imágenes sin idioma (sin texto) como último recurso para el póster.
  ALLOW_NEUTRAL_IMAGES: true,

  // Etiquetas automáticas
  NEW_DAYS: 60,          // "Nuevo": estrenos de los últimos N días
  JUST_ADDED_DAYS: 14,   // "Recién añadido": títulos agregados en una actualización posterior a la primera

  // Máximo de títulos por fila generada (Todas las películas, géneros, canales...). El resto va en la tarjeta "Ver todo".
  ROW_LIMIT: 10,

  CONCURRENCY: 6,        // descargas simultáneas durante la sincronización

  // Tamaños de imagen de TMDB
  IMG: { poster: 'w342', backdrop: 'w1280', logo: 'w500', still: 'w300' },

  // Guardar también las imágenes de los episodios para uso sin conexión
  CACHE_EPISODE_STILLS: true,

  // Fuente de iconos (Google Material Symbols Outlined) — se guarda para uso sin conexión
  ICON_FONT_CSS: 'https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&display=block',

  // Solo se usa para videos .m3u8 (HLS) en navegadores que no lo soportan de forma nativa
  HLS_JS_URL: 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js'
};
