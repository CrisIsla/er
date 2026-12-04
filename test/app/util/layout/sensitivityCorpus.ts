/**
 * The diagrams the parameter sensitivity is measured on, beyond the five
 * shipped examples and `HIERARCHY_ERDOC`.
 *
 * Not a suite -- Jest only picks up *.test.* / *.spec.* files.
 *
 * The five examples are the diagrams the values in `params.ts` were settled
 * on, so they cannot say whether a value is any good elsewhere. These are the
 * elsewhere: none of them was used to pick a value.
 */

export type CorpusDiagram = { name: string; erDoc: string };

/**
 * The diagrams of the user study that are not shipped examples.
 *
 * The first eight are the ones its pairs of versions compared (the ninth was
 * `company`). Their sources are not in the repository, so they are rebuilt
 * from the screenshots the study showed: the entities, relationships,
 * hierarchies and aggregations are the ones drawn there, but the screenshots
 * hide the attributes, so the attributes here are a reconstruction, and from
 * `universidad` on they are placeholders (`x1`, `x2`...).
 *
 * The last three are the diagrams the study's tasks started from, as they were.
 */
export const STUDY_DIAGRAMS: CorpusDiagram[] = [
  {
    name: "pedido",
    erDoc: `
entity Cliente {
  id key
  nombre
  apellido
  direccion
  edad
}
entity Pedido {
  id key
  contenido
}
relation Realiza(Cliente, Pedido)
`,
  },
  {
    name: "frecuente",
    erDoc: `
entity Cliente {
  id key
  nombre
  apellido
  direccion
  edad
}
entity Pedido {
  id key
  contenido
}
entity Cliente_frecuente extends Cliente {
  numero_de_compras
}
relation Realiza(Cliente, Pedido)
`,
  },
  {
    name: "agregacion",
    erDoc: `
entity Cliente {
  id key
  nombre
  apellido
  direccion
  edad
}
entity Paquete {
  id key
  contenido
}
entity Repartidor {
  id key
  nombre
}
entity Cliente_frecuente extends Cliente {
  numero_de_compras
}
relation Entrega(Repartidor, Paquete)
aggregation Pedido_agg(Entrega)
relation Realiza(Cliente, Pedido_agg)
`,
  },
  {
    name: "universidad",
    erDoc: `
entity Persona { x1 key }
entity Estudiante extends Persona {}
entity Docente extends Persona {}
entity Funcionario extends Persona {}
entity Pregrado extends Estudiante {}
entity Postgrado extends Estudiante {}
entity Curso { x1 key }
entity Departamento { x1 key }
relation Dicta(Docente, Curso)
relation Inscribe(Estudiante, Curso)
relation Pertenece(Curso, Departamento)
`,
  },
  {
    name: "torneo",
    erDoc: `
entity Equipo { x1 key }
entity Torneo { x1 key }
entity Cuota { x1 key }
entity Árbitro { x1 key }
entity Partido { x1 key }
entity Comisión { x1 key }
entity Cancha { x1 key }
relation Participa(Equipo, Torneo)
aggregation Inscripción(Participa)
relation Paga(Inscripción, Cuota)
relation Arbitra(Árbitro, Partido)
aggregation Designación(Arbitra)
relation Supervisa(Comisión, Designación)
relation Programa(Torneo, Partido)
relation Se_juega_en(Partido, Cancha)
`,
  },
  {
    name: "metro",
    erDoc: `
entity Conductor { x1 key }
entity Tren { x1 key }
entity Línea { x1 key }
entity Incidente { x1 key }
entity Estación { x1 key }
entity Andén { x1 key }
relation Opera(Conductor, Tren, Línea)
aggregation Servicio(Opera)
relation Registra(Servicio, Incidente)
relation Pertenece(Línea, Estación)
relation Tiene(Estación, Andén)
`,
  },
  {
    name: "editorial",
    erDoc: `
entity Obra { x1 key }
entity Novela extends Obra {}
entity Ensayo extends Obra {}
entity Cómic extends Obra {}
entity Autor { x1 key }
entity Editorial { x1 key }
entity Ilustrador { x1 key }
entity Revista { x1 key }
relation Escribe(Autor, Obra)
relation Publica(Editorial, Obra)
relation Ilustra(Ilustrador, Obra)
relation Reseña(Revista, Obra)
`,
  },
  {
    name: "supervision",
    erDoc: `
entity Empleado {
  x1 key
  x2
  x3
}
entity Departamento {
  x1 key
  x2
  x3
}
entity Proyecto {
  x1 key
  x2
  x3
}
relation Supervisa(Empleado: [Jefe, Subordinado])
relation Trabaja_en(Empleado, Departamento)
relation Participa(Empleado, Proyecto)
`,
  },
  {
    name: "tarea-1",
    erDoc: `
entity Alumno {
  rut key
  nombre
  fono
  edad
}

entity Docente {
  rut key
  nombre
  sueldo
}

entity Tutor extends Docente {
  turno
}

entity Curso {
  codigo key
  nivel
}

entity Libro {
  codigo key
  titulo
  autor
}

entity Prueba {
  codigo key
  tipo
  nota
}

entity Taller {
  codigo key
  nombre
  cupo
}

entity Sala {
  numero key
  piso
}

entity Aula {
  numero key
  piso
}

entity Pupitre depends on Ubicado {
  numero pkey
  fila
}

relation Dicta(Docente, Curso) {
  horas
}

relation Cursa(Alumno, Curso 1!)

relation Presta(Docente, Alumno, Libro) {
  fecha
}

relation Dirige(Tutor, Taller) {
  hora
}

relation Rinde(Alumno, Prueba) {
  fecha
}

relation Asiste(Alumno, Taller)

relation Usa(Taller, Sala)

relation Ocupa(Alumno 1, Pupitre 1) {
  desde
}

relation Ubicado(Aula, Pupitre 1!)
`,
  },
  {
    name: "tarea-2",
    erDoc: `
entity Musico {
  rut key
  nombre
}

entity Cantante extends Musico {
  registro
}

entity Banda {
  nombre key
  genero
}

entity Escenario {
  numero key
  aforo
}

entity Tecnico {
  rut key
  turno
}

entity Equipo {
  codigo key
  tipo
}

entity Entrada {
  folio key
  precio
}

entity Asistente {
  rut key
  edad
}

entity Sponsor {
  nombre key
  rubro
}

relation Integra(Musico, Banda 1!)

relation Toca(Banda, Escenario) {
  hora
}

aggregation Show(Toca)

relation Monta(Tecnico, Equipo, Escenario) {
  fecha
}

relation Accede(Entrada, Show 1)

relation Asiste(Asistente, Show) {
  asiento
}

relation Compra(Asistente, Entrada 1!)

relation Patrocina(Sponsor, Banda)
`,
  },
  {
    name: "tarea-3",
    erDoc: `
entity Mesero {
  rut key
  nombre
}

entity Mesa {
  numero key
  puestos
}

entity Cliente {
  rut key
  nombre
}

entity Pedido {
  numero key
  hora
}

entity Proveedor {
  rut key
  nombre
}

entity Ingrediente {
  codigo key
  nombre
}

entity Plato {
  codigo key
  precio
}

entity Chef {
  rut key
  nombre
}

relation Atiende(Mesero, Mesa)

relation Reserva(Cliente, Mesa) {
  fecha
}

relation Hace(Cliente, Pedido 1!)

relation Incluye(Pedido, Plato) {
  cantidad
}

relation Lleva(Plato, Ingrediente)

relation Provee(Proveedor, Ingrediente)

relation Prepara(Chef, Plato)
`,
  },
];

/**
 * Thirteen diagrams written for the sensitivity measurement, all of them before
 * any of it was run, so that nothing about them could be chosen to favour one
 * value over another. Ordinary database-course subjects, nine to eighteen
 * figures each before their attributes, with weak entities, roles, ternary
 * relationships, hierarchies, composite attributes and aggregations among them.
 */
export const EXTRA_DIAGRAMS: CorpusDiagram[] = [
  {
    name: "biblioteca",
    erDoc: `
entity Socio {
  rut key
  nombre
  telefono
}
entity Libro {
  isbn key
  titulo
  anio
}
entity Ejemplar depends on Copia_de {
  numero pkey
  estado
}
entity Autor {
  id key
  nombre
}
entity Editorial {
  nombre key
  pais
}
relation Copia_de(Libro, Ejemplar 1!)
relation Presta(Socio, Ejemplar) {
  fecha
  devolucion
}
relation Escribe(Autor N, Libro M)
relation Publica(Editorial 1, Libro N)
`,
  },
  {
    name: "hospital",
    erDoc: `
entity Persona {
  rut key
  nombre
  fecha_nac
}
entity Paciente extends Persona {
  prevision
}
entity Medico extends Persona {
  registro
}
entity Enfermero extends Persona {
  turno
}
entity Especialidad {
  codigo key
  nombre
}
entity Sala {
  numero key
  piso
  camas
}
entity Medicamento {
  codigo key
  nombre
  dosis
}
relation Atiende(Medico, Paciente) {
  fecha
  diagnostico
}
relation Tiene(Medico N, Especialidad 1)
relation Internado_en(Paciente N, Sala 1)
relation Cuida(Enfermero, Sala)
relation Receta(Medico, Paciente, Medicamento) {
  cantidad
}
`,
  },
  {
    name: "aerolinea",
    erDoc: `
entity Aeropuerto {
  codigo key
  ciudad
  pais
}
entity Vuelo {
  numero key
  fecha
  duracion
}
entity Avion {
  matricula key
  capacidad
}
entity Modelo {
  nombre key
  fabricante
}
entity Pasajero {
  pasaporte key
  nombre
}
entity Piloto {
  licencia key
  nombre
  horas
}
relation Sale_de(Vuelo N, Aeropuerto 1)
relation Llega_a(Vuelo N, Aeropuerto 1)
relation Usa(Vuelo N, Avion 1)
relation Es_de(Avion N, Modelo 1)
relation Reserva(Pasajero, Vuelo) {
  asiento
  clase
}
relation Pilotea(Piloto, Vuelo)
relation Habilitado(Piloto, Modelo)
`,
  },
  {
    name: "tienda",
    erDoc: `
entity Cliente {
  id key
  nombre
  direccion: [calle, ciudad, region]
  email
}
entity Pedido {
  numero key
  fecha
  total
}
entity Producto {
  sku key
  nombre
  precio
}
entity Categoria {
  codigo key
  nombre
}
entity Proveedor {
  rut key
  razon_social
}
entity Bodega {
  codigo key
  ubicacion
}
entity Pago depends on Paga {
  numero pkey
  monto
  medio
}
relation Hace(Cliente 1, Pedido N!)
relation Incluye(Pedido, Producto) {
  cantidad
}
relation Pertenece(Producto N, Categoria 1)
relation Subcategoria(Categoria: [Padre 1, Hija N])
relation Provee(Proveedor, Producto) {
  costo
}
relation Almacena(Bodega, Producto) {
  stock
}
relation Paga(Pedido, Pago 1!)
`,
  },
  {
    name: "facultad",
    erDoc: `
entity Estudiante {
  matricula key
  nombre
  ingreso
}
entity Carrera {
  codigo key
  nombre
}
entity Facultad {
  nombre key
  decano
}
entity Curso {
  sigla key
  nombre
  creditos
}
entity Seccion depends on Se_dicta {
  numero pkey
  semestre
}
entity Profesor {
  rut key
  nombre
  grado
}
entity Sala {
  codigo key
  capacidad
}
entity Evaluacion {
  id key
  tipo
  ponderacion
}
relation Estudia(Estudiante N, Carrera 1)
relation Pertenece(Carrera N, Facultad 1)
relation Se_dicta(Curso, Seccion 1!)
relation Dicta(Profesor 1, Seccion N)
relation Ocupa(Seccion, Sala) {
  horario
}
relation Inscribe(Estudiante, Seccion)
aggregation Inscripcion(Inscribe)
relation Rinde(Inscripcion, Evaluacion) {
  nota
}
relation Requisito(Curso: [Previo, Posterior])
`,
  },
  {
    name: "hotel",
    erDoc: `
entity Hotel {
  codigo key
  nombre
  ciudad
  estrellas
}
entity Habitacion depends on Tiene {
  numero pkey
  piso
}
entity Tipo {
  nombre key
  precio
  capacidad
}
entity Huesped {
  documento key
  nombre
  pais
}
entity Servicio {
  codigo key
  descripcion
  tarifa
}
entity Empleado {
  rut key
  nombre
}
entity Recepcionista extends Empleado {
  idiomas
}
entity Mucama extends Empleado {
  turno
}
relation Tiene(Hotel, Habitacion 1!)
relation Es_tipo(Habitacion N, Tipo 1)
relation Reserva(Huesped, Habitacion) {
  entrada
  salida
}
relation Consume(Huesped, Servicio) {
  fecha
}
relation Trabaja_en(Empleado N, Hotel 1)
relation Limpia(Mucama, Habitacion)
relation Registra(Recepcionista, Huesped)
`,
  },
  {
    name: "cine",
    erDoc: `
entity Pelicula {
  id key
  titulo
  duracion
}
entity Genero {
  nombre key
}
entity Actor {
  id key
  nombre
}
entity Director {
  id key
  nombre
}
entity Cine {
  nombre key
  comuna
}
entity Sala depends on Posee {
  numero pkey
  butacas
}
relation Posee(Cine, Sala 1!)
relation Exhibe(Pelicula, Sala) {
  horario
  precio
}
relation Actua(Actor, Pelicula) {
  papel
}
relation Dirige(Director 1, Pelicula N)
relation Clasifica(Pelicula, Genero)
`,
  },
  {
    name: "red-social",
    erDoc: `
entity Usuario {
  alias key
  correo
  creado
}
entity Publicacion {
  id key
  texto
  fecha
}
entity Foto extends Publicacion {
  resolucion
}
entity Video extends Publicacion {
  duracion
}
entity Comentario depends on Sobre {
  numero pkey
  texto
}
entity Grupo {
  nombre key
  descripcion
}
entity Etiqueta {
  palabra key
}
relation Sigue(Usuario: [Seguidor, Seguido])
relation Publica(Usuario 1, Publicacion N)
relation Sobre(Publicacion, Comentario 1!)
relation Escribe(Usuario 1, Comentario N)
relation Participa(Usuario, Grupo) {
  desde
}
relation Marca(Publicacion, Etiqueta)
relation Reacciona(Usuario, Publicacion) {
  tipo
}
`,
  },
  {
    name: "taller",
    erDoc: `
entity Cliente {
  rut key
  nombre
  telefono
}
entity Vehiculo {
  patente key
  marca
  modelo
  anio
}
entity Orden {
  numero key
  fecha
  estado
}
entity Mecanico {
  rut key
  nombre
  especialidad
}
entity Repuesto {
  codigo key
  descripcion
  precio
}
relation Posee(Cliente 1, Vehiculo N)
relation Genera(Vehiculo 1, Orden N)
relation Asignada(Orden, Mecanico) {
  horas
}
relation Utiliza(Orden, Repuesto) {
  cantidad
}
`,
  },
  {
    name: "liga",
    erDoc: `
entity Equipo {
  nombre key
  ciudad
  fundacion
}
entity Jugador {
  rut key
  nombre
  posicion
}
entity Entrenador {
  rut key
  nombre
}
entity Partido {
  id key
  fecha
  resultado
}
entity Estadio {
  nombre key
  capacidad
}
entity Arbitro {
  rut key
  nombre
  categoria
}
entity Temporada {
  anio key
}
relation Juega_en(Jugador N, Equipo 1) {
  dorsal
}
relation Dirige(Entrenador 1, Equipo 1)
relation Local(Equipo 1, Partido N)
relation Visita(Equipo 1, Partido N)
relation Se_juega(Partido N, Estadio 1)
relation Arbitra(Arbitro, Partido)
relation Corresponde(Partido N, Temporada 1)
relation Anota(Jugador, Partido) {
  minuto
}
`,
  },
  {
    name: "inmobiliaria",
    erDoc: `
entity Propiedad {
  rol key
  direccion
  superficie
  precio
}
entity Casa extends Propiedad {
  pisos
}
entity Departamento extends Propiedad {
  numero
}
entity Terreno extends Propiedad {
  uso
}
entity Edificio {
  nombre key
  comuna
}
entity Agente {
  rut key
  nombre
  comision
}
entity Cliente {
  rut key
  nombre
  telefono
}
entity Banco {
  nombre key
}
relation Esta_en(Departamento N, Edificio 1)
relation Visita(Agente, Cliente, Propiedad) {
  fecha
}
relation Compra(Cliente, Propiedad)
aggregation Venta(Compra)
relation Financia(Banco, Venta) {
  monto
  plazo
}
relation Gestiona(Agente 1, Propiedad N)
`,
  },
  {
    name: "museo",
    erDoc: `
entity Museo {
  nombre key
  ciudad
}
entity Sala depends on Contiene {
  numero pkey
  tema
}
entity Obra {
  codigo key
  titulo
  anio
}
entity Pintura extends Obra {
  tecnica
}
entity Escultura extends Obra {
  material
}
entity Artista {
  id key
  nombre
  nacionalidad
}
entity Exposicion {
  nombre key
  inicio
  termino
}
entity Curador {
  rut key
  nombre
}
relation Contiene(Museo, Sala 1!)
relation Expuesta_en(Obra N, Sala 1)
relation Crea(Artista, Obra)
relation Incluye(Exposicion, Obra)
relation Organiza(Curador, Exposicion)
relation Maestro(Artista: [Mentor 1, Aprendiz N])
`,
  },
  {
    name: "logistica",
    erDoc: `
entity Cliente {
  rut key
  nombre
  giro
}
entity Envio {
  guia key
  fecha
  peso
}
entity Paquete depends on Compone {
  numero pkey
  volumen
}
entity Camion {
  patente key
  capacidad
  anio
}
entity Conductor {
  rut key
  nombre
  licencia
}
entity Ruta {
  codigo key
  distancia
}
entity Ciudad {
  nombre key
  region
}
entity Bodega {
  codigo key
  superficie
}
entity Seguro {
  poliza key
  cobertura
}
relation Solicita(Cliente 1, Envio N)
relation Compone(Envio, Paquete 1!)
relation Transporta(Camion, Conductor, Envio) {
  salida
}
relation Sigue(Envio N, Ruta 1)
relation Origen(Ruta N, Ciudad 1)
relation Destino(Ruta N, Ciudad 1)
relation Ubicada(Bodega N, Ciudad 1)
relation Guarda(Bodega, Paquete) {
  desde
}
relation Cubre(Seguro 1, Envio 1)
`,
  },
];
