import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ActivityLogsPage } from './pages/ActivityLogsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { InventoryPage } from './pages/InventoryPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PosBillingPage } from './pages/PosBillingPage';
import { ProductsPage } from './pages/ProductsPage';
import { ProfilePage } from './pages/ProfilePage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SalesmanDashboardPage } from './pages/SalesmanDashboardPage';
import { SalesmenPage } from './pages/SalesmenPage';
import { SettingsPage } from './pages/SettingsPage';
import { StockMovementsPage } from './pages/StockMovementsPage';

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-[#172554]">
      <div className="text-center space-y-2">
        <div className="w-8 h-8 border-4 border-[#2563EB] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-sm font-semibold">Loading AL QASR...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function AdminOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'ADMIN') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function DashboardRouter() {
  const { user } = useAuth();
  return user?.role === 'ADMIN' ? <AdminDashboardPage /> : <SalesmanDashboardPage />;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster
          position="top-right"
          toastOptions={{
            duration: 3500,
            style: { fontSize: '13px', borderRadius: '10px' },
          }}
        />
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardRouter />} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="stock-movements" element={<StockMovementsPage />} />
            <Route path="pos" element={<PosBillingPage defaultTab="pos" />} />
            <Route path="my-sales" element={<PosBillingPage defaultTab="history" />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />

            {/* Admin-only routes */}
            <Route
              path="categories"
              element={
                <AdminOnlyRoute>
                  <CategoriesPage />
                </AdminOnlyRoute>
              }
            />
            <Route
              path="purchases"
              element={
                <AdminOnlyRoute>
                  <PurchasesPage />
                </AdminOnlyRoute>
              }
            />
            <Route
              path="salesmen"
              element={
                <AdminOnlyRoute>
                  <SalesmenPage />
                </AdminOnlyRoute>
              }
            />
            <Route
              path="reports"
              element={
                <AdminOnlyRoute>
                  <ReportsPage />
                </AdminOnlyRoute>
              }
            />
            <Route
              path="activity-logs"
              element={
                <AdminOnlyRoute>
                  <ActivityLogsPage />
                </AdminOnlyRoute>
              }
            />
            <Route
              path="settings"
              element={
                <AdminOnlyRoute>
                  <SettingsPage />
                </AdminOnlyRoute>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
