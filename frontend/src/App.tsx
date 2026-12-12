import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from '@/hooks/useAuth'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { SuperAdminLayout } from '@/layouts/SuperAdminLayout'
import { Login } from '@/pages/Login'
import { Pacientes } from '@/pages/Pacientes'
import { Equipo } from '@/pages/Equipo'
import { Prestaciones } from '@/pages/Prestaciones'
import { Configuracion } from '@/pages/Configuracion'
import { GestorIA } from '@/pages/GestorIA'
import { ConectarClaude } from '@/pages/ConectarClaude'
import { Cobros } from '@/pages/Cobros'
import { AgendaOnline } from '@/pages/AgendaOnline'
import { AgendarPublico } from '@/pages/AgendarPublico'
import { Consentimientos } from '@/pages/Consentimientos'

// Páginas pesadas con carga diferida: FullCalendar (Agenda), la ficha del paciente y
// el CRM concentraban casi 2MB en el bundle inicial. Cada una baja recién al entrar.
const Agenda = lazy(() => import('@/pages/Agenda').then((m) => ({ default: m.Agenda })))
const AgendaPreview = lazy(() => import('@/pages/AgendaPreview').then((m) => ({ default: m.AgendaPreview })))
const FichaPacienteRoute = lazy(() => import('@/pages/FichaPacienteRoute').then((m) => ({ default: m.FichaPacienteRoute })))
const Crm = lazy(() => import('@/pages/Crm').then((m) => ({ default: m.Crm })))
const Asistente = lazy(() => import('@/pages/Asistente').then((m) => ({ default: m.Asistente })))
import { Boxes } from '@/pages/Boxes'
import { Suscripcion } from '@/pages/Suscripcion'
import { GestionCajas } from '@/pages/GestionCajas'
import { FormularioPublico } from '@/pages/FormularioPublico'
import { Liquidaciones } from '@/pages/Liquidaciones'
import { MisLiquidaciones } from '@/pages/MisLiquidaciones'
import { LiquidacionPrint } from '@/pages/LiquidacionPrint'
import { PlanPrint } from '@/pages/PlanPrint'
import { CajaPrint } from '@/pages/CajaPrint'
import { ComprobantePrint } from '@/pages/ComprobantePrint'
import { PagosPrint } from '@/pages/PagosPrint'
import { ReporteCajasPrint } from '@/pages/ReporteCajasPrint'
import { Presupuestos } from '@/pages/Presupuestos'
import { Reportes } from '@/pages/Reportes'
import { Ayuda } from '@/pages/Ayuda'
import { AdminDashboard } from '@/pages/admin/Dashboard'
import { AdminClinicas } from '@/pages/admin/Clinicas'
import { AdminClinicaDetalle } from '@/pages/admin/ClinicaDetalle'
import { AdminLeads } from '@/pages/admin/Leads'
import { AdminPlanes } from '@/pages/admin/PlanesSuscripcion'
import { AdminPagos } from '@/pages/admin/Pagos'
import { AdminConfiguracion } from '@/pages/admin/Configuracion'

// Una sola entrada "Liquidaciones": el gestor (o admin) ve la vista de todo el equipo;
// el resto, su propia liquidación. Misma URL para poder linkearla sin depender del rol.
function LiquidacionesEntrada() {
  const { user } = useAuth()
  return user?.permisos?.puedeGestionarLiquidaciones ? <Liquidaciones /> : <MisLiquidaciones />
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<div className="min-h-screen grid place-items-center text-sm text-slate-400">Cargando…</div>}>
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* Páginas públicas (sin sesión): reserva de hora + formulario de captación. */}
          <Route path="/c/:slug/agendar/:token" element={<AgendarPublico />} />
          <Route path="/c/:slug/formulario/:token" element={<FormularioPublico />} />
          {/* Las landings de marketing/campaña viven en el sitio web (web/), no en la app. */}
          <Route
            element={
              <ProtectedRoute>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/agenda" element={<Agenda />} />
            <Route path="/agenda-preview" element={<AgendaPreview />} />
            <Route path="/pacientes" element={<Pacientes />} />
            <Route path="/pacientes/:id" element={<FichaPacienteRoute />} />
            <Route path="/presupuestos" element={<Presupuestos />} />
            <Route path="/cobros" element={<Cobros />} />
            <Route path="/gestion-cajas" element={<GestionCajas />} />
            <Route path="/agendamiento-online" element={<AgendaOnline />} />
            <Route path="/crm" element={<Crm />} />
            <Route path="/consentimientos" element={<Consentimientos />} />
            <Route path="/recetas-documentos" element={<Consentimientos grupoInicial="DOCUMENTO" />} />
            <Route path="/suscripcion" element={<Suscripcion />} />
            <Route path="/reportes" element={<Reportes />} />
            <Route path="/asistente" element={<Asistente />} />
            <Route path="/liquidaciones" element={<LiquidacionesEntrada />} />
            <Route path="/mis-liquidaciones" element={<Navigate to="/liquidaciones" replace />} />
            <Route path="/prestaciones" element={<Prestaciones />} />
            <Route path="/equipo" element={<Equipo />} />
            <Route path="/configuracion" element={<Configuracion />} />
            <Route path="/gestor-ia" element={<GestorIA />} />
            <Route path="/conectar-claude" element={<ConectarClaude />} />
            <Route path="/boxes" element={<Boxes />} />
            <Route path="/ayuda" element={<Ayuda />} />
          </Route>
          <Route path="/plataforma" element={<SuperAdminLayout />}>
            <Route index element={<AdminDashboard />} />
            <Route path="clinicas" element={<AdminClinicas />} />
            <Route path="clinicas/:id" element={<AdminClinicaDetalle />} />
            <Route path="leads" element={<AdminLeads />} />
            <Route path="pagos" element={<AdminPagos />} />
            <Route path="planes" element={<AdminPlanes />} />
            <Route path="configuracion" element={<AdminConfiguracion />} />
          </Route>
          <Route path="/print/liquidacion/:id" element={<ProtectedRoute><LiquidacionPrint /></ProtectedRoute>} />
          <Route path="/print/plan/:id" element={<ProtectedRoute><PlanPrint /></ProtectedRoute>} />
          <Route path="/print/caja/:cajaId/:sesionId" element={<ProtectedRoute><CajaPrint /></ProtectedRoute>} />
          <Route path="/print/cobro/:id" element={<ProtectedRoute><ComprobantePrint /></ProtectedRoute>} />
          <Route path="/print/pagos/:pacienteId" element={<ProtectedRoute><PagosPrint /></ProtectedRoute>} />
          <Route path="/print/reporte-cajas" element={<ProtectedRoute><ReporteCajasPrint /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/agenda" replace />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  )
}
