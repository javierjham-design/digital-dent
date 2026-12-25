-- CreateTable
CREATE TABLE "Configuracion" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "nombre" TEXT NOT NULL DEFAULT 'Mi clínica',
    "rut" TEXT,
    "direccion" TEXT NOT NULL DEFAULT '',
    "ciudad" TEXT NOT NULL DEFAULT 'Temuco',
    "telefono" TEXT NOT NULL DEFAULT '',
    "whatsapp" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "logoUrl" TEXT,
    "mensajeWA" TEXT NOT NULL DEFAULT 'Hola {nombre}, te escribimos de *{clinica}* para confirmar tu cita el {fecha} en {direccion}.',
    "mensajeWACrm" TEXT NOT NULL DEFAULT 'Hola {nombre}, te contactamos de *{clinica}*. ¿Cómo podemos ayudarte?',
    "mensajeReservaWA" TEXT NOT NULL DEFAULT '¡Hola! Ya agendé mi hora para el {dia} a las {hora} h. Quedo atento/a a la confirmación.',
    "waEnabled" BOOLEAN NOT NULL DEFAULT false,
    "waNumero" TEXT,
    "waHorasAntes" INTEGER NOT NULL DEFAULT 24,
    "waApiKey" TEXT,
    "waConnectionId" TEXT,
    "waWebhookSecret" TEXT,
    "waTemplateName" TEXT,
    "waTemplateLang" TEXT NOT NULL DEFAULT 'es',
    "automatizacionesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "recordatoriosEnabled" BOOLEAN NOT NULL DEFAULT true,
    "recordatorioHora1" TEXT NOT NULL DEFAULT '12:00',
    "recordatorio2Enabled" BOOLEAN NOT NULL DEFAULT true,
    "recordatorioHora2" TEXT NOT NULL DEFAULT '18:00',
    "waTemplateRecordatorio" TEXT,
    "waTemplateRecordInsist" TEXT,
    "tubotTemplates" TEXT,
    "recapturaNoShowEnabled" BOOLEAN NOT NULL DEFAULT false,
    "waTemplateRecapturaNoShow" TEXT,
    "recapturaTratEnabled" BOOLEAN NOT NULL DEFAULT false,
    "waTemplateRecapturaTrat" TEXT,
    "recapturaTratDias" INTEGER,
    "waTwilioSid" TEXT,
    "waTwilioToken" TEXT,
    "waTemplateSid" TEXT,
    "agendaWhEnabled" BOOLEAN NOT NULL DEFAULT false,
    "agendaWhConnectionId" TEXT,
    "agendaWhSecret" TEXT,
    "googleRefreshToken" TEXT,
    "googleAccessToken" TEXT,
    "googleTokenExpiresAt" TIMESTAMP(3),
    "googleAccountEmail" TEXT,
    "googleConnectedAt" TIMESTAMP(3),
    "googleConnectedById" TEXT,
    "googleConnectedByName" TEXT,
    "googleSyncError" TEXT,
    "googleSyncErrorAt" TIMESTAMP(3),
    "metaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "metaPixelId" TEXT,
    "metaCapiToken" TEXT,
    "metaTestCode" TEXT,
    "metaTestCodeHasta" TIMESTAMP(3),
    "metaCrmEnabled" BOOLEAN NOT NULL DEFAULT false,
    "metaCrmDatasetId" TEXT,
    "metaCrmAccessToken" TEXT,
    "metaLeadAdsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "metaPageId" TEXT,
    "metaPageAccessToken" TEXT,
    "metaLeadAdsUltimo" TEXT,
    "crmToken" TEXT,
    "crmDiasSinGestion" INTEGER NOT NULL DEFAULT 4,
    "crmCampanas" TEXT,
    "noShowAutoHoras" INTEGER,
    "recapturaDiasPerdido" INTEGER,
    "pais" TEXT NOT NULL DEFAULT 'CL',
    "pagoOnlineEnabled" BOOLEAN NOT NULL DEFAULT false,
    "flowApiKey" TEXT,
    "flowSecretKey" TEXT,
    "flowSandbox" BOOLEAN NOT NULL DEFAULT true,
    "emailNotificaciones" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Configuracion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailEnviado" (
    "id" TEXT NOT NULL,
    "para" TEXT NOT NULL,
    "asunto" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "pacienteId" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'ENVIADO',
    "providerId" TEXT,
    "error" TEXT,
    "enviadoPorId" TEXT,
    "enviadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailEnviado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "titulo" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "username" TEXT,
    "password" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'staff',
    "rut" TEXT,
    "especialidad" TEXT,
    "telefono" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "passwordChangedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "puedeRecibirPagos" BOOLEAN NOT NULL DEFAULT false,
    "puedeModificarPrecio" BOOLEAN NOT NULL DEFAULT false,
    "puedeAplicarDescuento" BOOLEAN NOT NULL DEFAULT false,
    "puedeRevertirCompletado" BOOLEAN NOT NULL DEFAULT false,
    "puedeEditarPagos" BOOLEAN NOT NULL DEFAULT false,
    "puedeGestionarLiquidaciones" BOOLEAN NOT NULL DEFAULT false,
    "puedeGestionarCrm" BOOLEAN NOT NULL DEFAULT false,
    "puedeEliminar" BOOLEAN NOT NULL DEFAULT false,
    "puedeGestionarCajas" BOOLEAN NOT NULL DEFAULT false,
    "puedeConfigurarClinica" BOOLEAN NOT NULL DEFAULT false,
    "puedeGestionarEquipo" BOOLEAN NOT NULL DEFAULT false,
    "puedeGestionarPrestaciones" BOOLEAN NOT NULL DEFAULT false,
    "puedeDesbloquearPlanes" BOOLEAN NOT NULL DEFAULT false,
    "puedeGestionarAgenda" BOOLEAN NOT NULL DEFAULT false,
    "puedeVerReportes" BOOLEAN NOT NULL DEFAULT false,
    "puedeGestionarPacientes" BOOLEAN NOT NULL DEFAULT false,
    "areaDental" BOOLEAN NOT NULL DEFAULT true,
    "areaEstetica" BOOLEAN NOT NULL DEFAULT false,
    "areaMedico" BOOLEAN NOT NULL DEFAULT false,
    "googleCalendarId" TEXT,
    "googleSyncToken" TEXT,
    "googleSyncedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Paciente" (
    "id" TEXT NOT NULL,
    "numero" INTEGER,
    "rut" TEXT,
    "otroDocId" TEXT,
    "nombre" TEXT NOT NULL,
    "apellido" TEXT NOT NULL,
    "nombreSocial" TEXT,
    "fechaNacimiento" TIMESTAMP(3),
    "genero" TEXT,
    "sexo" TEXT,
    "nacionalidad" TEXT,
    "migrante" TEXT,
    "puebloOriginario" TEXT,
    "telefono" TEXT,
    "telefonoFijo" TEXT,
    "email" TEXT,
    "direccion" TEXT,
    "ciudad" TEXT,
    "comuna" TEXT,
    "prevision" TEXT,
    "actividad" TEXT,
    "empleador" TEXT,
    "apoderado" TEXT,
    "rutApoderado" TEXT,
    "referencia" TEXT,
    "tipoPaciente" TEXT,
    "numeroInterno" TEXT,
    "alergias" TEXT,
    "antecedentes" TEXT,
    "observaciones" TEXT,
    "contactoEmergencia" TEXT,
    "telefonoEmergencia" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Paciente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReagendaResolucion" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "nota" TEXT,
    "resueltoPor" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReagendaResolucion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComentarioAdministrativo" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "autorNombre" TEXT NOT NULL,
    "autorId" TEXT,
    "texto" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComentarioAdministrativo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MensajePaciente" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "citaId" TEXT,
    "tipo" TEXT NOT NULL,
    "categoria" TEXT NOT NULL,
    "asunto" TEXT,
    "cuerpo" TEXT,
    "enviadoA" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'ENVIADO',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MensajePaciente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cita" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "duracion" INTEGER NOT NULL DEFAULT 30,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "tipo" TEXT,
    "notas" TEXT,
    "sala" TEXT,
    "boxId" TEXT,
    "sobrecupo" BOOLEAN NOT NULL DEFAULT false,
    "confirmadoWA" BOOLEAN NOT NULL DEFAULT false,
    "origen" TEXT,
    "linkAgendaId" TEXT,
    "abonoRequerido" BOOLEAN NOT NULL DEFAULT false,
    "abonoPagado" BOOLEAN NOT NULL DEFAULT false,
    "reservaRevisada" BOOLEAN NOT NULL DEFAULT false,
    "googleEventId" TEXT,
    "googleSyncedAt" TIMESTAMP(3),
    "googleSyncError" TEXT,
    "waMessageSid" TEXT,
    "waDeliveryStatus" TEXT,
    "waDeliveryReason" TEXT,
    "waReenvios" INTEGER NOT NULL DEFAULT 0,
    "recapturaAt" TIMESTAMP(3),
    "motivoCancelacion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cita_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaEventoEntrante" (
    "id" TEXT NOT NULL,
    "providerMsgId" TEXT NOT NULL,
    "citaId" TEXT,
    "tipo" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaEventoEntrante_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CitaLog" (
    "id" TEXT NOT NULL,
    "citaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "detalle" TEXT NOT NULL,
    "userName" TEXT NOT NULL DEFAULT 'Sistema',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CitaLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FichaClinica" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "grupoSanguineo" TEXT,
    "fumador" BOOLEAN NOT NULL DEFAULT false,
    "embarazada" BOOLEAN NOT NULL DEFAULT false,
    "diabetico" BOOLEAN NOT NULL DEFAULT false,
    "hipertenso" BOOLEAN NOT NULL DEFAULT false,
    "cardiopatia" BOOLEAN NOT NULL DEFAULT false,
    "anticoagulantes" BOOLEAN NOT NULL DEFAULT false,
    "medicamentos" TEXT,
    "notasClinicas" TEXT,
    "alertasMedicas" TEXT,
    "enfermedadesNotas" TEXT,
    "motivoAtencion" TEXT,
    "impresionMedica" TEXT,
    "resumenDiagnostico" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FichaClinica_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Diente" (
    "id" TEXT NOT NULL,
    "fichaId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "cara" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'SANO',
    "color" TEXT,
    "notas" TEXT,

    CONSTRAINT "Diente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Prestacion" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "precio" DOUBLE PRECISION NOT NULL,
    "duracion" INTEGER NOT NULL DEFAULT 30,
    "categoria" TEXT,
    "categoriaId" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Prestacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoriaPrestacion" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "area" TEXT NOT NULL DEFAULT 'DENTAL',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "noLiquidable" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CategoriaPrestacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ZonaFacial" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombreClinico" TEXT NOT NULL,
    "nombreVisible" TEXT NOT NULL,
    "grupo" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ZonaFacial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ZonaFicha" (
    "id" TEXT NOT NULL,
    "fichaId" TEXT NOT NULL,
    "zonaId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'SANO',
    "color" TEXT,
    "notas" TEXT,

    CONSTRAINT "ZonaFicha_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TratamientoZona" (
    "id" TEXT NOT NULL,
    "tratamientoId" TEXT NOT NULL,
    "zonaId" TEXT NOT NULL,

    CONSTRAINT "TratamientoZona_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DibujoFacial" (
    "id" TEXT NOT NULL,
    "fichaId" TEXT NOT NULL,
    "genero" TEXT NOT NULL DEFAULT 'F',
    "trazos" TEXT NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DibujoFacial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tratamiento" (
    "id" TEXT NOT NULL,
    "fichaId" TEXT NOT NULL,
    "planId" TEXT,
    "seccionId" TEXT,
    "prestacionId" TEXT NOT NULL,
    "doctorId" TEXT,
    "diente" INTEGER,
    "cara" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'PLANIFICADO',
    "precio" DOUBLE PRECISION NOT NULL,
    "descuento" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notas" TEXT,
    "paraCobro" BOOLEAN NOT NULL DEFAULT false,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fechaCompletado" TIMESTAMP(3),

    CONSTRAINT "Tratamiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanTratamiento" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "doctorTitularId" TEXT,
    "nombre" TEXT NOT NULL DEFAULT 'Plan de tratamiento',
    "area" TEXT NOT NULL DEFAULT 'DENTAL',
    "estado" TEXT NOT NULL DEFAULT 'ACTIVO',
    "bloqueado" BOOLEAN NOT NULL DEFAULT false,
    "notas" TEXT,
    "fechaInicio" TIMESTAMP(3),
    "recapturaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanTratamiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeccionPlan" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "titulo" TEXT NOT NULL DEFAULT 'Sección',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "fechaTentativa" TIMESTAMP(3),
    "diasDesdeAnterior" INTEGER,
    "tiempoUnidad" TEXT NOT NULL DEFAULT 'DIAS',
    "notas" TEXT,

    CONSTRAINT "SeccionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Evolucion" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "tratamientoId" TEXT,
    "autorId" TEXT,
    "texto" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Evolucion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "userNombre" TEXT,
    "accion" TEXT NOT NULL,
    "entidad" TEXT NOT NULL,
    "entidadId" TEXT,
    "pacienteId" TEXT,
    "resumen" TEXT NOT NULL,
    "datosPrevios" TEXT,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Presupuesto" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notas" TEXT,
    "vigencia" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Presupuesto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemPresupuesto" (
    "id" TEXT NOT NULL,
    "presupuestoId" TEXT NOT NULL,
    "prestacionId" TEXT NOT NULL,
    "diente" INTEGER,
    "cantidad" INTEGER NOT NULL DEFAULT 1,
    "precioUnitario" DOUBLE PRECISION NOT NULL,
    "descuento" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "subtotal" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "ItemPresupuesto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedioPago" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "comision" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "requiereReferencia" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MedioPago_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cobro" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "concepto" TEXT NOT NULL,
    "monto" DOUBLE PRECISION NOT NULL,
    "montoNeto" DOUBLE PRECISION,
    "comisionMonto" DOUBLE PRECISION,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "medioPagoId" TEXT,
    "metodoPago" TEXT,
    "medioPago2Id" TEXT,
    "monto2" DOUBLE PRECISION,
    "numeroReferencia2" TEXT,
    "reciboUsuarioId" TEXT,
    "cajaId" TEXT,
    "fechaPago" TIMESTAMP(3),
    "notas" TEXT,
    "numeroReferencia" TEXT,
    "numeroBoleta" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivoAnulacion" TEXT,
    "anuladoAt" TIMESTAMP(3),
    "anuladoPorId" TEXT,
    "anuladoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cobro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Caja" (
    "id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL DEFAULT 0,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "saldoInicial" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Caja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SesionCaja" (
    "id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL DEFAULT 0,
    "cajaId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'ABIERTA',
    "saldoApertura" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "abiertaPorId" TEXT NOT NULL,
    "abiertaPorNombre" TEXT,
    "abiertaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cerradaPorId" TEXT,
    "cerradaPorNombre" TEXT,
    "cerradaAt" TIMESTAMP(3),
    "saldoEsperado" DOUBLE PRECISION,
    "saldoReal" DOUBLE PRECISION,
    "diferencia" DOUBLE PRECISION,
    "efectivoRetirado" DOUBLE PRECISION,
    "efectivoDejado" DOUBLE PRECISION,
    "totalIngresos" DOUBLE PRECISION,
    "totalEgresos" DOUBLE PRECISION,
    "observaciones" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SesionCaja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CajaUsuario" (
    "cajaId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "CajaUsuario_pkey" PRIMARY KEY ("cajaId","userId")
);

-- CreateTable
CREATE TABLE "MovimientoCaja" (
    "id" TEXT NOT NULL,
    "cajaId" TEXT NOT NULL,
    "sesionCajaId" TEXT,
    "tipo" TEXT NOT NULL,
    "monto" DOUBLE PRECISION NOT NULL,
    "descripcion" TEXT NOT NULL,
    "categoria" TEXT,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cobroId" TEXT,
    "userId" TEXT NOT NULL,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivoAnulacion" TEXT,
    "anuladoAt" TIMESTAMP(3),
    "anuladoPorId" TEXT,
    "anuladoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MovimientoCaja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PagoOnline" (
    "id" TEXT NOT NULL,
    "cobroId" TEXT,
    "citaId" TEXT,
    "pacienteId" TEXT,
    "proveedor" TEXT NOT NULL DEFAULT 'FLOW',
    "concepto" TEXT NOT NULL,
    "monto" DOUBLE PRECISION NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'CREADO',
    "commerceOrder" TEXT,
    "flowToken" TEXT,
    "url" TEXT,
    "email" TEXT,
    "pagadoAt" TIMESTAMP(3),
    "creadoPorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PagoOnline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CobroItem" (
    "id" TEXT NOT NULL,
    "cobroId" TEXT NOT NULL,
    "tratamientoId" TEXT,
    "planId" TEXT,
    "descripcion" TEXT NOT NULL,
    "monto" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "CobroItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contrato" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "porcentaje" DOUBLE PRECISION,
    "montoFijo" DOUBLE PRECISION,
    "descripcion" TEXT,
    "fechaInicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fechaFin" TIMESTAMP(3),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MontoFijoPrestacion" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "prestacionId" TEXT NOT NULL,
    "montoFijo" DOUBLE PRECISION NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MontoFijoPrestacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Liquidacion" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "contratoId" TEXT NOT NULL,
    "periodo" TEXT NOT NULL,
    "totalBruto" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalLiquidado" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estado" TEXT NOT NULL DEFAULT 'BORRADOR',
    "notas" TEXT,
    "fechaPago" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Liquidacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiquidacionAdjunto" (
    "id" TEXT NOT NULL,
    "liquidacionId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "subidoPorId" TEXT,
    "subidoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiquidacionAdjunto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiquidacionItem" (
    "id" TEXT NOT NULL,
    "liquidacionId" TEXT NOT NULL,
    "tratamientoId" TEXT NOT NULL,
    "prestacionNombre" TEXT NOT NULL,
    "pacienteNombre" TEXT NOT NULL,
    "diente" TEXT,
    "fechaCompletado" TIMESTAMP(3) NOT NULL,
    "precioTratamiento" DOUBLE PRECISION NOT NULL,
    "porcentajeAplicado" DOUBLE PRECISION,
    "montoFijoAplicado" DOUBLE PRECISION,
    "montoPagado" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "comisionAplicada" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "medioPago" TEXT,
    "montoLiquidado" DOUBLE PRECISION NOT NULL,
    "origenCalculo" TEXT,

    CONSTRAINT "LiquidacionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HorarioDoctor" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "diaSemana" INTEGER NOT NULL,
    "horaInicio" TEXT NOT NULL,
    "horaFin" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "recesoActivo" BOOLEAN NOT NULL DEFAULT false,
    "recesoInicio" TEXT,
    "recesoFin" TEXT,
    "sobrecupoActivo" BOOLEAN NOT NULL DEFAULT false,
    "sobrecupoInicio" TEXT,
    "sobrecupoFin" TEXT,
    "boxId" TEXT,

    CONSTRAINT "HorarioDoctor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Box" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "tipo" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Box_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BloqueoAgenda" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3) NOT NULL,
    "motivo" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "googleEventId" TEXT,
    "googleSyncedAt" TIMESTAMP(3),
    "googleSyncError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BloqueoAgenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkAgenda" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "doctorId" TEXT NOT NULL,
    "tipoCita" TEXT NOT NULL DEFAULT 'EVALUACION',
    "comentarioCita" TEXT,
    "duracionMin" INTEGER NOT NULL DEFAULT 30,
    "usaHorarioDoctor" BOOLEAN NOT NULL DEFAULT true,
    "anticipacionHoras" INTEGER NOT NULL DEFAULT 12,
    "diasMaxFuturo" INTEGER NOT NULL DEFAULT 30,
    "requierePago" BOOLEAN NOT NULL DEFAULT false,
    "montoAbono" INTEGER NOT NULL DEFAULT 0,
    "mensajeConfirmacion" TEXT,
    "color" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LinkAgenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkAgendaProfesional" (
    "linkId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "LinkAgendaProfesional_pkey" PRIMARY KEY ("linkId","userId")
);

-- CreateTable
CREATE TABLE "LinkAgendaVentana" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "diaSemana" INTEGER NOT NULL,
    "horaInicio" TEXT NOT NULL,
    "horaFin" TEXT NOT NULL,

    CONSTRAINT "LinkAgendaVentana_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "apellido" TEXT,
    "telefono" TEXT,
    "email" TEXT,
    "rut" TEXT,
    "motivo" TEXT,
    "tratamiento" TEXT,
    "piezasReemplazar" TEXT,
    "tiempoDesdePerdida" TEXT,
    "plazoTratamiento" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'NUEVO',
    "origen" TEXT NOT NULL DEFAULT 'FORMULARIO',
    "campana" TEXT,
    "externalId" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "utmTerm" TEXT,
    "fbclid" TEXT,
    "ctwaClid" TEXT,
    "gclid" TEXT,
    "msclkid" TEXT,
    "ttclid" TEXT,
    "twclid" TEXT,
    "liFatId" TEXT,
    "igclid" TEXT,
    "dclid" TEXT,
    "fbp" TEXT,
    "fbc" TEXT,
    "referrer" TEXT,
    "landing" TEXT,
    "tituloPagina" TEXT,
    "pantalla" TEXT,
    "locale" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "primeraVisita" TIMESTAMP(3),
    "ultimaVisita" TIMESTAMP(3),
    "fechaAgenda" TIMESTAMP(3),
    "agendaFuente" TEXT,
    "asistio" BOOLEAN,
    "recapturaNoShowAt" TIMESTAMP(3),
    "pacienteId" TEXT,
    "citaId" TEXT,
    "responsableId" TEXT,
    "metaEventId" TEXT,
    "metaEnviado" BOOLEAN NOT NULL DEFAULT false,
    "leadgenId" TEXT,
    "formularioId" TEXT,
    "formularioNombre" TEXT,
    "camposExtra" TEXT,
    "metaCrmEtapas" TEXT,
    "crmScheduleEnviado" BOOLEAN NOT NULL DEFAULT false,
    "ultimoIngresoAt" TIMESTAMP(3),
    "vecesIngresado" INTEGER NOT NULL DEFAULT 1,
    "ingresos" TEXT,
    "ultimoOrigen" TEXT,
    "ultimaCampana" TEXT,
    "ultimoLeadgenId" TEXT,
    "scheduleEventId" TEXT,
    "scheduleCapiEnviado" BOOLEAN NOT NULL DEFAULT false,
    "ultimaGestionAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadNota" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "autorId" TEXT,
    "autorNombre" TEXT,
    "tipo" TEXT NOT NULL DEFAULT 'NOTA',
    "texto" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadNota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlantillaConsentimiento" (
    "id" TEXT NOT NULL,
    "categoria" TEXT NOT NULL DEFAULT 'CONSENTIMIENTO',
    "codigo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "contenidoHtml" TEXT NOT NULL,
    "camposRequeridos" TEXT NOT NULL DEFAULT 'nombre,rut,fechaNacimiento',
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlantillaConsentimiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Consentimiento" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "plantillaId" TEXT,
    "categoria" TEXT NOT NULL DEFAULT 'CONSENTIMIENTO',
    "codigo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "contenidoHtml" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'BORRADOR',
    "firmaTipo" TEXT,
    "firmaPacienteImg" TEXT,
    "firmadoNombre" TEXT,
    "firmadoDocumento" TEXT,
    "firmadoAt" TIMESTAMP(3),
    "generadoPorId" TEXT,
    "generadoPorNombre" TEXT,
    "responsableId" TEXT,
    "responsableNombre" TEXT,
    "planId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Consentimiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentoPaciente" (
    "id" TEXT NOT NULL,
    "pacienteId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "dientes" TEXT,
    "descripcion" TEXT,
    "nombre" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "subidoPorId" TEXT,
    "subidoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentoPaciente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AsistenteSesion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "titulo" TEXT NOT NULL DEFAULT 'Nueva consulta',
    "mapaCifrado" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AsistenteSesion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AsistenteMensaje" (
    "id" TEXT NOT NULL,
    "sesionId" TEXT NOT NULL,
    "rol" TEXT NOT NULL,
    "contenido" TEXT NOT NULL,
    "herramientas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AsistenteMensaje_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AsistenteResultado" (
    "id" TEXT NOT NULL,
    "sesionId" TEXT NOT NULL,
    "mensajeId" TEXT NOT NULL,
    "herramienta" TEXT NOT NULL,
    "parametros" TEXT NOT NULL,
    "columnas" TEXT NOT NULL,
    "filas" TEXT NOT NULL,
    "totalFilas" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AsistenteResultado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AsistenteAuditoria" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sesionId" TEXT NOT NULL,
    "mensajeId" TEXT,
    "modelo" TEXT NOT NULL,
    "herramientas" TEXT NOT NULL,
    "iteraciones" INTEGER NOT NULL,
    "tokensEntrada" INTEGER NOT NULL,
    "tokensSalida" INTEGER NOT NULL,
    "tokensCacheLeidos" INTEGER NOT NULL,
    "tokensCacheEscritos" INTEGER NOT NULL,
    "costoUsd" DOUBLE PRECISION NOT NULL,
    "latenciaMs" INTEGER NOT NULL,
    "estado" TEXT NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AsistenteAuditoria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailEnviado_pacienteId_createdAt_idx" ON "EmailEnviado"("pacienteId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailEnviado_tipo_createdAt_idx" ON "EmailEnviado"("tipo", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_rut_key" ON "User"("rut");

-- CreateIndex
CREATE UNIQUE INDEX "Paciente_numero_key" ON "Paciente"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "Paciente_rut_key" ON "Paciente"("rut");

-- CreateIndex
CREATE INDEX "ReagendaResolucion_pacienteId_creadoEn_idx" ON "ReagendaResolucion"("pacienteId", "creadoEn");

-- CreateIndex
CREATE INDEX "Cita_googleEventId_idx" ON "Cita"("googleEventId");

-- CreateIndex
CREATE INDEX "Cita_waMessageSid_idx" ON "Cita"("waMessageSid");

-- CreateIndex
CREATE INDEX "Cita_doctorId_fecha_idx" ON "Cita"("doctorId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "WaEventoEntrante_providerMsgId_key" ON "WaEventoEntrante"("providerMsgId");

-- CreateIndex
CREATE UNIQUE INDEX "FichaClinica_pacienteId_key" ON "FichaClinica"("pacienteId");

-- CreateIndex
CREATE UNIQUE INDEX "Diente_fichaId_numero_cara_key" ON "Diente"("fichaId", "numero", "cara");

-- CreateIndex
CREATE UNIQUE INDEX "CategoriaPrestacion_nombre_area_key" ON "CategoriaPrestacion"("nombre", "area");

-- CreateIndex
CREATE UNIQUE INDEX "ZonaFacial_codigo_key" ON "ZonaFacial"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "ZonaFicha_fichaId_zonaId_key" ON "ZonaFicha"("fichaId", "zonaId");

-- CreateIndex
CREATE UNIQUE INDEX "TratamientoZona_tratamientoId_zonaId_key" ON "TratamientoZona"("tratamientoId", "zonaId");

-- CreateIndex
CREATE UNIQUE INDEX "DibujoFacial_fichaId_key" ON "DibujoFacial"("fichaId");

-- CreateIndex
CREATE INDEX "AuditLog_pacienteId_fecha_idx" ON "AuditLog"("pacienteId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "Presupuesto_numero_key" ON "Presupuesto"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "Cobro_numero_key" ON "Cobro"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "Caja_numero_key" ON "Caja"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "Caja_nombre_key" ON "Caja"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "SesionCaja_numero_key" ON "SesionCaja"("numero");

-- CreateIndex
CREATE INDEX "SesionCaja_cajaId_estado_idx" ON "SesionCaja"("cajaId", "estado");

-- CreateIndex
CREATE INDEX "SesionCaja_cajaId_abiertaAt_idx" ON "SesionCaja"("cajaId", "abiertaAt");

-- CreateIndex
CREATE INDEX "MovimientoCaja_cajaId_fecha_idx" ON "MovimientoCaja"("cajaId", "fecha");

-- CreateIndex
CREATE INDEX "MovimientoCaja_sesionCajaId_idx" ON "MovimientoCaja"("sesionCajaId");

-- CreateIndex
CREATE UNIQUE INDEX "PagoOnline_commerceOrder_key" ON "PagoOnline"("commerceOrder");

-- CreateIndex
CREATE INDEX "PagoOnline_cobroId_idx" ON "PagoOnline"("cobroId");

-- CreateIndex
CREATE INDEX "PagoOnline_estado_createdAt_idx" ON "PagoOnline"("estado", "createdAt");

-- CreateIndex
CREATE INDEX "CobroItem_planId_idx" ON "CobroItem"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "MontoFijoPrestacion_doctorId_prestacionId_key" ON "MontoFijoPrestacion"("doctorId", "prestacionId");

-- CreateIndex
CREATE INDEX "LiquidacionAdjunto_liquidacionId_idx" ON "LiquidacionAdjunto"("liquidacionId");

-- CreateIndex
CREATE UNIQUE INDEX "LiquidacionItem_tratamientoId_key" ON "LiquidacionItem"("tratamientoId");

-- CreateIndex
CREATE UNIQUE INDEX "HorarioDoctor_doctorId_diaSemana_key" ON "HorarioDoctor"("doctorId", "diaSemana");

-- CreateIndex
CREATE INDEX "Box_activo_orden_idx" ON "Box"("activo", "orden");

-- CreateIndex
CREATE INDEX "BloqueoAgenda_doctorId_inicio_idx" ON "BloqueoAgenda"("doctorId", "inicio");

-- CreateIndex
CREATE INDEX "BloqueoAgenda_googleEventId_idx" ON "BloqueoAgenda"("googleEventId");

-- CreateIndex
CREATE UNIQUE INDEX "LinkAgenda_token_key" ON "LinkAgenda"("token");

-- CreateIndex
CREATE INDEX "LinkAgenda_doctorId_idx" ON "LinkAgenda"("doctorId");

-- CreateIndex
CREATE INDEX "LinkAgendaProfesional_userId_idx" ON "LinkAgendaProfesional"("userId");

-- CreateIndex
CREATE INDEX "LinkAgendaVentana_linkId_idx" ON "LinkAgendaVentana"("linkId");

-- CreateIndex
CREATE INDEX "Lead_estado_createdAt_idx" ON "Lead"("estado", "createdAt");

-- CreateIndex
CREATE INDEX "Lead_estado_ultimaGestionAt_idx" ON "Lead"("estado", "ultimaGestionAt");

-- CreateIndex
CREATE INDEX "Lead_origen_idx" ON "Lead"("origen");

-- CreateIndex
CREATE INDEX "LeadNota_leadId_createdAt_idx" ON "LeadNota"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "PlantillaConsentimiento_activo_orden_idx" ON "PlantillaConsentimiento"("activo", "orden");

-- CreateIndex
CREATE INDEX "PlantillaConsentimiento_categoria_activo_idx" ON "PlantillaConsentimiento"("categoria", "activo");

-- CreateIndex
CREATE INDEX "Consentimiento_pacienteId_createdAt_idx" ON "Consentimiento"("pacienteId", "createdAt");

-- CreateIndex
CREATE INDEX "Consentimiento_estado_idx" ON "Consentimiento"("estado");

-- CreateIndex
CREATE INDEX "DocumentoPaciente_pacienteId_createdAt_idx" ON "DocumentoPaciente"("pacienteId", "createdAt");

-- CreateIndex
CREATE INDEX "AsistenteSesion_userId_updatedAt_idx" ON "AsistenteSesion"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "AsistenteMensaje_sesionId_createdAt_idx" ON "AsistenteMensaje"("sesionId", "createdAt");

-- CreateIndex
CREATE INDEX "AsistenteResultado_sesionId_idx" ON "AsistenteResultado"("sesionId");

-- CreateIndex
CREATE INDEX "AsistenteAuditoria_createdAt_idx" ON "AsistenteAuditoria"("createdAt");

-- CreateIndex
CREATE INDEX "AsistenteAuditoria_userId_createdAt_idx" ON "AsistenteAuditoria"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "ReagendaResolucion" ADD CONSTRAINT "ReagendaResolucion_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioAdministrativo" ADD CONSTRAINT "ComentarioAdministrativo_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MensajePaciente" ADD CONSTRAINT "MensajePaciente_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MensajePaciente" ADD CONSTRAINT "MensajePaciente_citaId_fkey" FOREIGN KEY ("citaId") REFERENCES "Cita"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cita" ADD CONSTRAINT "Cita_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cita" ADD CONSTRAINT "Cita_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cita" ADD CONSTRAINT "Cita_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "Box"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CitaLog" ADD CONSTRAINT "CitaLog_citaId_fkey" FOREIGN KEY ("citaId") REFERENCES "Cita"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FichaClinica" ADD CONSTRAINT "FichaClinica_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Diente" ADD CONSTRAINT "Diente_fichaId_fkey" FOREIGN KEY ("fichaId") REFERENCES "FichaClinica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prestacion" ADD CONSTRAINT "Prestacion_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "CategoriaPrestacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZonaFicha" ADD CONSTRAINT "ZonaFicha_fichaId_fkey" FOREIGN KEY ("fichaId") REFERENCES "FichaClinica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZonaFicha" ADD CONSTRAINT "ZonaFicha_zonaId_fkey" FOREIGN KEY ("zonaId") REFERENCES "ZonaFacial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TratamientoZona" ADD CONSTRAINT "TratamientoZona_tratamientoId_fkey" FOREIGN KEY ("tratamientoId") REFERENCES "Tratamiento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TratamientoZona" ADD CONSTRAINT "TratamientoZona_zonaId_fkey" FOREIGN KEY ("zonaId") REFERENCES "ZonaFacial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DibujoFacial" ADD CONSTRAINT "DibujoFacial_fichaId_fkey" FOREIGN KEY ("fichaId") REFERENCES "FichaClinica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tratamiento" ADD CONSTRAINT "Tratamiento_fichaId_fkey" FOREIGN KEY ("fichaId") REFERENCES "FichaClinica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tratamiento" ADD CONSTRAINT "Tratamiento_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlanTratamiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tratamiento" ADD CONSTRAINT "Tratamiento_seccionId_fkey" FOREIGN KEY ("seccionId") REFERENCES "SeccionPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tratamiento" ADD CONSTRAINT "Tratamiento_prestacionId_fkey" FOREIGN KEY ("prestacionId") REFERENCES "Prestacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tratamiento" ADD CONSTRAINT "Tratamiento_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanTratamiento" ADD CONSTRAINT "PlanTratamiento_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanTratamiento" ADD CONSTRAINT "PlanTratamiento_doctorTitularId_fkey" FOREIGN KEY ("doctorTitularId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeccionPlan" ADD CONSTRAINT "SeccionPlan_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlanTratamiento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evolucion" ADD CONSTRAINT "Evolucion_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evolucion" ADD CONSTRAINT "Evolucion_tratamientoId_fkey" FOREIGN KEY ("tratamientoId") REFERENCES "Tratamiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evolucion" ADD CONSTRAINT "Evolucion_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Presupuesto" ADD CONSTRAINT "Presupuesto_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemPresupuesto" ADD CONSTRAINT "ItemPresupuesto_presupuestoId_fkey" FOREIGN KEY ("presupuestoId") REFERENCES "Presupuesto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemPresupuesto" ADD CONSTRAINT "ItemPresupuesto_prestacionId_fkey" FOREIGN KEY ("prestacionId") REFERENCES "Prestacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cobro" ADD CONSTRAINT "Cobro_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cobro" ADD CONSTRAINT "Cobro_medioPagoId_fkey" FOREIGN KEY ("medioPagoId") REFERENCES "MedioPago"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cobro" ADD CONSTRAINT "Cobro_medioPago2Id_fkey" FOREIGN KEY ("medioPago2Id") REFERENCES "MedioPago"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cobro" ADD CONSTRAINT "Cobro_reciboUsuarioId_fkey" FOREIGN KEY ("reciboUsuarioId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cobro" ADD CONSTRAINT "Cobro_cajaId_fkey" FOREIGN KEY ("cajaId") REFERENCES "Caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SesionCaja" ADD CONSTRAINT "SesionCaja_cajaId_fkey" FOREIGN KEY ("cajaId") REFERENCES "Caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CajaUsuario" ADD CONSTRAINT "CajaUsuario_cajaId_fkey" FOREIGN KEY ("cajaId") REFERENCES "Caja"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CajaUsuario" ADD CONSTRAINT "CajaUsuario_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_cajaId_fkey" FOREIGN KEY ("cajaId") REFERENCES "Caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_cobroId_fkey" FOREIGN KEY ("cobroId") REFERENCES "Cobro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_sesionCajaId_fkey" FOREIGN KEY ("sesionCajaId") REFERENCES "SesionCaja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoOnline" ADD CONSTRAINT "PagoOnline_cobroId_fkey" FOREIGN KEY ("cobroId") REFERENCES "Cobro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CobroItem" ADD CONSTRAINT "CobroItem_cobroId_fkey" FOREIGN KEY ("cobroId") REFERENCES "Cobro"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CobroItem" ADD CONSTRAINT "CobroItem_tratamientoId_fkey" FOREIGN KEY ("tratamientoId") REFERENCES "Tratamiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MontoFijoPrestacion" ADD CONSTRAINT "MontoFijoPrestacion_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MontoFijoPrestacion" ADD CONSTRAINT "MontoFijoPrestacion_prestacionId_fkey" FOREIGN KEY ("prestacionId") REFERENCES "Prestacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Liquidacion" ADD CONSTRAINT "Liquidacion_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Liquidacion" ADD CONSTRAINT "Liquidacion_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidacionAdjunto" ADD CONSTRAINT "LiquidacionAdjunto_liquidacionId_fkey" FOREIGN KEY ("liquidacionId") REFERENCES "Liquidacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidacionItem" ADD CONSTRAINT "LiquidacionItem_liquidacionId_fkey" FOREIGN KEY ("liquidacionId") REFERENCES "Liquidacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidacionItem" ADD CONSTRAINT "LiquidacionItem_tratamientoId_fkey" FOREIGN KEY ("tratamientoId") REFERENCES "Tratamiento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HorarioDoctor" ADD CONSTRAINT "HorarioDoctor_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HorarioDoctor" ADD CONSTRAINT "HorarioDoctor_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "Box"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BloqueoAgenda" ADD CONSTRAINT "BloqueoAgenda_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkAgenda" ADD CONSTRAINT "LinkAgenda_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkAgendaProfesional" ADD CONSTRAINT "LinkAgendaProfesional_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "LinkAgenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkAgendaProfesional" ADD CONSTRAINT "LinkAgendaProfesional_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkAgendaVentana" ADD CONSTRAINT "LinkAgendaVentana_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "LinkAgenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadNota" ADD CONSTRAINT "LeadNota_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consentimiento" ADD CONSTRAINT "Consentimiento_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoPaciente" ADD CONSTRAINT "DocumentoPaciente_pacienteId_fkey" FOREIGN KEY ("pacienteId") REFERENCES "Paciente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

