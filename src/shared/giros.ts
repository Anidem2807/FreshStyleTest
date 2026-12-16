// Giros de negocio para el onboarding: cada uno trae cómo se le dice al profesional, una paleta sugerida
// y servicios de ejemplo (el dueño los edita después). Precios orientativos en pesos.

export interface ServicioSugerido { categoria: string; nombre: string; duracion: number; precio: number }
export interface Giro {
  id: string;
  nombre: string;
  icono: string; // Material Symbols
  grupo: 'Belleza' | 'Bienestar' | 'Salud' | 'Otros';
  profesional: string; // "Barbero", "Estilista"…
  cliente: string; // "cliente" o "paciente"
  colores: { primario: string; fondo: string; acento: string };
  servicios: ServicioSugerido[];
}

const tierra = { primario: '#8a5a3b', fondo: '#f6efe6', acento: '#c08a5b' };

export const GIROS: Giro[] = [
  { id: 'barberia', nombre: 'Barbería', icono: 'content_cut', grupo: 'Belleza', profesional: 'Barbero', cliente: 'cliente', colores: { primario: '#5b4636', fondo: '#f3ede4', acento: '#b0793f' },
    servicios: [
      { categoria: 'Cabello', nombre: 'Corte clásico', duracion: 40, precio: 180 },
      { categoria: 'Cabello', nombre: 'Corte con diseño (fade)', duracion: 50, precio: 220 },
      { categoria: 'Barba', nombre: 'Arreglo de barba', duracion: 25, precio: 120 },
      { categoria: 'Barba', nombre: 'Afeitado con toalla caliente', duracion: 35, precio: 160 },
      { categoria: 'Paquetes', nombre: 'Corte + barba', duracion: 60, precio: 280 },
    ] },
  { id: 'salon', nombre: 'Salón de belleza / estética', icono: 'face_retouching_natural', grupo: 'Belleza', profesional: 'Estilista', cliente: 'cliente', colores: { primario: '#8a5a3b', fondo: '#f7efe7', acento: '#c9967a' },
    servicios: [
      { categoria: 'Cabello', nombre: 'Corte de dama', duracion: 45, precio: 250 },
      { categoria: 'Cabello', nombre: 'Corte de caballero', duracion: 30, precio: 180 },
      { categoria: 'Color', nombre: 'Tinte completo', duracion: 120, precio: 850 },
      { categoria: 'Color', nombre: 'Mechas / balayage', duracion: 180, precio: 1600 },
      { categoria: 'Peinado', nombre: 'Peinado de evento', duracion: 60, precio: 450 },
      { categoria: 'Tratamientos', nombre: 'Tratamiento de keratina', duracion: 150, precio: 1400 },
    ] },
  { id: 'unas', nombre: 'Uñas (manicure y pedicure)', icono: 'back_hand', grupo: 'Belleza', profesional: 'Manicurista', cliente: 'cliente', colores: { primario: '#9a5b5b', fondo: '#f8eeeb', acento: '#d4a18f' },
    servicios: [
      { categoria: 'Manos', nombre: 'Manicure básico', duracion: 40, precio: 200 },
      { categoria: 'Manos', nombre: 'Uñas acrílicas', duracion: 90, precio: 450 },
      { categoria: 'Manos', nombre: 'Gelish', duracion: 60, precio: 280 },
      { categoria: 'Manos', nombre: 'Retiro de acrílico', duracion: 30, precio: 120 },
      { categoria: 'Pies', nombre: 'Pedicure spa', duracion: 60, precio: 350 },
    ] },
  { id: 'pestanas', nombre: 'Pestañas y cejas', icono: 'visibility', grupo: 'Belleza', profesional: 'Lashista', cliente: 'cliente', colores: { primario: '#6e5246', fondo: '#f5eee8', acento: '#b98f78' },
    servicios: [
      { categoria: 'Pestañas', nombre: 'Extensiones clásicas', duracion: 120, precio: 650 },
      { categoria: 'Pestañas', nombre: 'Lifting de pestañas', duracion: 60, precio: 450 },
      { categoria: 'Pestañas', nombre: 'Retoque', duracion: 60, precio: 350 },
      { categoria: 'Cejas', nombre: 'Diseño de ceja', duracion: 30, precio: 200 },
      { categoria: 'Cejas', nombre: 'Laminado de ceja', duracion: 45, precio: 400 },
    ] },
  { id: 'maquillaje', nombre: 'Maquillaje', icono: 'brush', grupo: 'Belleza', profesional: 'Maquillista', cliente: 'cliente', colores: { primario: '#8c4f4f', fondo: '#f8efec', acento: '#cf9a86' },
    servicios: [
      { categoria: 'Maquillaje', nombre: 'Maquillaje social', duracion: 60, precio: 650 },
      { categoria: 'Maquillaje', nombre: 'Maquillaje de novia', duracion: 120, precio: 2500 },
      { categoria: 'Maquillaje', nombre: 'Prueba de maquillaje', duracion: 60, precio: 500 },
    ] },
  { id: 'depilacion', nombre: 'Depilación (cera o láser)', icono: 'auto_awesome', grupo: 'Belleza', profesional: 'Especialista', cliente: 'cliente', colores: tierra,
    servicios: [
      { categoria: 'Cera', nombre: 'Media pierna', duracion: 30, precio: 250 },
      { categoria: 'Cera', nombre: 'Axila', duracion: 15, precio: 120 },
      { categoria: 'Láser', nombre: 'Sesión láser zona chica', duracion: 20, precio: 400 },
      { categoria: 'Láser', nombre: 'Sesión láser zona grande', duracion: 45, precio: 900 },
    ] },
  { id: 'facial', nombre: 'Cosmetología y faciales', icono: 'face', grupo: 'Belleza', profesional: 'Cosmetóloga', cliente: 'cliente', colores: { primario: '#6f6048', fondo: '#f4f0e6', acento: '#b5a07a' },
    servicios: [
      { categoria: 'Faciales', nombre: 'Limpieza facial profunda', duracion: 60, precio: 600 },
      { categoria: 'Faciales', nombre: 'Hidratación facial', duracion: 45, precio: 500 },
      { categoria: 'Faciales', nombre: 'Peeling químico', duracion: 45, precio: 900 },
      { categoria: 'Valoración', nombre: 'Valoración de piel', duracion: 30, precio: 0 },
    ] },
  { id: 'tatuajes', nombre: 'Tatuajes y perforaciones', icono: 'ink_pen', grupo: 'Belleza', profesional: 'Tatuador', cliente: 'cliente', colores: { primario: '#4a3f35', fondo: '#efeae3', acento: '#9c7a54' },
    servicios: [
      { categoria: 'Tatuajes', nombre: 'Cotización / diseño', duracion: 30, precio: 0 },
      { categoria: 'Tatuajes', nombre: 'Sesión de tatuaje (2 h)', duracion: 120, precio: 2000 },
      { categoria: 'Perforaciones', nombre: 'Perforación con joya', duracion: 20, precio: 450 },
    ] },
  { id: 'spa', nombre: 'Spa y masajes', icono: 'spa', grupo: 'Bienestar', profesional: 'Terapeuta', cliente: 'cliente', colores: { primario: '#6b6a4b', fondo: '#f2f0e6', acento: '#a8a47a' },
    servicios: [
      { categoria: 'Masajes', nombre: 'Masaje relajante 60 min', duracion: 60, precio: 700 },
      { categoria: 'Masajes', nombre: 'Masaje descontracturante', duracion: 60, precio: 800 },
      { categoria: 'Masajes', nombre: 'Piedras calientes', duracion: 90, precio: 1100 },
      { categoria: 'Corporal', nombre: 'Exfoliación corporal', duracion: 45, precio: 600 },
    ] },
  { id: 'medicina_estetica', nombre: 'Medicina estética', icono: 'vaccines', grupo: 'Salud', profesional: 'Médico', cliente: 'paciente', colores: { primario: '#6b5a4e', fondo: '#f5f1ec', acento: '#b49a84' },
    servicios: [
      { categoria: 'Consulta', nombre: 'Valoración', duracion: 30, precio: 500 },
      { categoria: 'Tratamientos', nombre: 'Aplicación de toxina botulínica', duracion: 45, precio: 4500 },
      { categoria: 'Tratamientos', nombre: 'Ácido hialurónico', duracion: 60, precio: 5500 },
    ] },
  { id: 'dental', nombre: 'Consultorio dental', icono: 'dentistry', grupo: 'Salud', profesional: 'Dentista', cliente: 'paciente', colores: { primario: '#55707a', fondo: '#f1f2ee', acento: '#9fb2b0' },
    servicios: [
      { categoria: 'Consulta', nombre: 'Consulta y valoración', duracion: 30, precio: 400 },
      { categoria: 'Preventivo', nombre: 'Limpieza dental', duracion: 45, precio: 700 },
      { categoria: 'Preventivo', nombre: 'Blanqueamiento', duracion: 90, precio: 3500 },
      { categoria: 'Tratamientos', nombre: 'Resina', duracion: 60, precio: 900 },
      { categoria: 'Ortodoncia', nombre: 'Ajuste de brackets', duracion: 30, precio: 600 },
    ] },
  { id: 'fisioterapia', nombre: 'Fisioterapia y rehabilitación', icono: 'physical_therapy', grupo: 'Salud', profesional: 'Fisioterapeuta', cliente: 'paciente', colores: { primario: '#5d6b55', fondo: '#f0f1ea', acento: '#9aa88a' },
    servicios: [
      { categoria: 'Consulta', nombre: 'Valoración inicial', duracion: 45, precio: 500 },
      { categoria: 'Sesiones', nombre: 'Sesión de fisioterapia', duracion: 50, precio: 550 },
      { categoria: 'Sesiones', nombre: 'Masaje deportivo', duracion: 50, precio: 600 },
    ] },
  { id: 'podologia', nombre: 'Podología', icono: 'footprint', grupo: 'Salud', profesional: 'Podólogo', cliente: 'paciente', colores: tierra,
    servicios: [
      { categoria: 'Consulta', nombre: 'Consulta podológica', duracion: 30, precio: 400 },
      { categoria: 'Tratamientos', nombre: 'Uña encarnada', duracion: 45, precio: 700 },
      { categoria: 'Tratamientos', nombre: 'Quiropodia', duracion: 45, precio: 500 },
    ] },
  { id: 'nutricion', nombre: 'Nutrición', icono: 'nutrition', grupo: 'Salud', profesional: 'Nutriólogo', cliente: 'paciente', colores: { primario: '#66704a', fondo: '#f2f2e8', acento: '#a7ae7c' },
    servicios: [
      { categoria: 'Consultas', nombre: 'Primera consulta', duracion: 60, precio: 600 },
      { categoria: 'Consultas', nombre: 'Seguimiento', duracion: 30, precio: 400 },
      { categoria: 'Consultas', nombre: 'Consulta en línea', duracion: 30, precio: 400 },
    ] },
  { id: 'psicologia', nombre: 'Psicología y terapia', icono: 'psychology', grupo: 'Salud', profesional: 'Terapeuta', cliente: 'paciente', colores: { primario: '#6a5d6e', fondo: '#f3f0ef', acento: '#a798a5' },
    servicios: [
      { categoria: 'Sesiones', nombre: 'Sesión individual', duracion: 50, precio: 700 },
      { categoria: 'Sesiones', nombre: 'Terapia de pareja', duracion: 80, precio: 1100 },
      { categoria: 'Sesiones', nombre: 'Sesión en línea', duracion: 50, precio: 650 },
    ] },
  { id: 'consultorio', nombre: 'Consultorio médico', icono: 'stethoscope', grupo: 'Salud', profesional: 'Médico', cliente: 'paciente', colores: { primario: '#53687a', fondo: '#f0f2f2', acento: '#98aab6' },
    servicios: [
      { categoria: 'Consultas', nombre: 'Consulta general', duracion: 30, precio: 500 },
      { categoria: 'Consultas', nombre: 'Certificado médico', duracion: 20, precio: 300 },
    ] },
  { id: 'optica', nombre: 'Óptica y optometría', icono: 'eyeglasses', grupo: 'Salud', profesional: 'Optometrista', cliente: 'paciente', colores: { primario: '#5a6470', fondo: '#f1f1ef', acento: '#a2a9b0' },
    servicios: [
      { categoria: 'Exámenes', nombre: 'Examen de la vista', duracion: 30, precio: 250 },
      { categoria: 'Lentes', nombre: 'Adaptación de lentes de contacto', duracion: 45, precio: 400 },
    ] },
  { id: 'mascotas', nombre: 'Estética canina / veterinaria', icono: 'pets', grupo: 'Otros', profesional: 'Groomer', cliente: 'cliente', colores: { primario: '#7a5b3e', fondo: '#f5efe5', acento: '#c39b6b' },
    servicios: [
      { categoria: 'Baño', nombre: 'Baño perro chico', duracion: 60, precio: 250 },
      { categoria: 'Baño', nombre: 'Baño perro grande', duracion: 90, precio: 400 },
      { categoria: 'Estética', nombre: 'Corte de raza', duracion: 90, precio: 450 },
      { categoria: 'Consulta', nombre: 'Consulta veterinaria', duracion: 30, precio: 450 },
    ] },
  { id: 'fitness', nombre: 'Entrenamiento, yoga y pilates', icono: 'self_improvement', grupo: 'Bienestar', profesional: 'Instructor', cliente: 'cliente', colores: { primario: '#6c5f4b', fondo: '#f3efe7', acento: '#b3a184' },
    servicios: [
      { categoria: 'Clases', nombre: 'Clase personal', duracion: 60, precio: 400 },
      { categoria: 'Clases', nombre: 'Clase de prueba', duracion: 60, precio: 0 },
      { categoria: 'Evaluación', nombre: 'Evaluación física', duracion: 45, precio: 300 },
    ] },
  { id: 'otro', nombre: 'Otro servicio con citas', icono: 'event', grupo: 'Otros', profesional: 'Profesional', cliente: 'cliente', colores: tierra,
    servicios: [
      { categoria: 'General', nombre: 'Consulta', duracion: 30, precio: 300 },
      { categoria: 'General', nombre: 'Servicio estándar', duracion: 60, precio: 500 },
    ] },
];

export const giroPorId = (id: string) => GIROS.find((g) => g.id === id) ?? GIROS[GIROS.length - 1];

/** Paletas listas (clara y rústica por defecto). */
export const PALETAS = [
  { nombre: 'Neutro', colores: { primario: '#1c1c1a', fondo: '#f3f2ef', acento: '#8b8a85' } },
  { nombre: 'Piedra', colores: { primario: '#3d3b38', fondo: '#efede9', acento: '#a39e95' } },
  { nombre: 'Café tierra', colores: tierra },
  { nombre: 'Arena', colores: { primario: '#7d6a50', fondo: '#f5f0e6', acento: '#c2aa82' } },
  { nombre: 'Barro', colores: { primario: '#9a5b3f', fondo: '#f7eee7', acento: '#d39a76' } },
  { nombre: 'Olivo', colores: { primario: '#66704a', fondo: '#f2f2e8', acento: '#a7ae7c' } },
  { nombre: 'Rosa viejo', colores: { primario: '#9a5b5b', fondo: '#f8eeeb', acento: '#d4a18f' } },
  { nombre: 'Pizarra', colores: { primario: '#53687a', fondo: '#f0f2f2', acento: '#98aab6' } },
  { nombre: 'Carbón', colores: { primario: '#3f3a36', fondo: '#f1efec', acento: '#a08c74' } },
  { nombre: 'Ciruela', colores: { primario: '#6a4a63', fondo: '#f4eff2', acento: '#b493a9' } },
];
