import Workspace, { Landing } from "./components/Workspace";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

// Authentication Pages
import Signup from "./pages/Signup.jsx";
import Login from "./pages/Login.jsx";

// Dashboard and Website Management
import Dashboard from "./pages/Dashboard.jsx";
import { Websites } from "./pages/Websites.jsx";

// Analytics and Machine Learning Pages
import Analytics from "./pages/Analytics.jsx";
import Prediction from "./pages/Prediction.jsx";
import Anomalies from "./pages/Anomalies.jsx";
//new code
import CSVAnalytics from "./pages/CSVAnalytics.jsx";

// Phase 8 - Alerts and Monitoring
import Alerts from "./pages/Alerts.jsx";
import AlertSettings from "./pages/AlertSettings.jsx";

// Protected Route
import ProtectedRoute from "./components/ProtectedRoute.jsx";




export default function App() {

    return (

        <BrowserRouter>

            <Routes>

                {/* Default Route */}

                <Route
                    path="/"
                    element={<Landing />}
                />


                {/* Public Routes */}

                <Route
                    path="/signup"
                    element={<Signup />}
                />

                <Route
                    path="/login"
                    element={<Login />}
                />


                {/* Protected Dashboard */}

                <Route
                    path="/dashboard"
                    element={
                        <ProtectedRoute>
                            {(user) => <Workspace><Dashboard user={user} /></Workspace>}
                        </ProtectedRoute>
                    }
                />


                {/* Website Management */}

                <Route
                    path="/websites"
                    element={
                        <ProtectedRoute>
                            {() => <Workspace><Websites /></Workspace>}
                        </ProtectedRoute>
                    }
                />


                {/* Traffic Analytics */}

                <Route
                    path="/analytics"
                    element={
                        <ProtectedRoute>
                            {() => <Workspace><Analytics /></Workspace>}
                        </ProtectedRoute>
                    }
                />


                {/* AI Traffic Prediction */}

                <Route
                    path="/prediction"
                    element={
                        <ProtectedRoute>
                            {() => <Workspace><Prediction /></Workspace>}
                        </ProtectedRoute>
                    }
                />


                {/* AI Anomaly Detection */}

                <Route
                    path="/anomalies"
                    element={
                        <ProtectedRoute>
                            {() => <Workspace><Anomalies /></Workspace>}
                        </ProtectedRoute>
                    }
                />


                {/* Phase 8 - Alerts and Notifications */}

                <Route
                    path="/alerts"
                    element={
                        <ProtectedRoute>
                            {() => <Workspace><Alerts /></Workspace>}
                        </ProtectedRoute>
                    }
                />


                {/* Phase 8 - Alert Settings */}

                <Route
                    path="/alert-settings"
                    element={
                        <ProtectedRoute>
                            {() => <Workspace><AlertSettings /></Workspace>}
                        </ProtectedRoute>
                    }
                />


                {/* Invalid URL Handling */}

                <Route
                    path="*"
                    element={<Navigate to="/login" replace />}
                />

                {/* CSV Prediction Route */}
                {/* new code */}
                <Route
                    path="/csv-analytics"
                    element={
                    <ProtectedRoute>
                        {() => (
                            <Workspace>
                            <CSVAnalytics />
                            </Workspace>
                        )}
                    </ProtectedRoute>
                    }
                />
                
           </Routes>

        </BrowserRouter>

    );

}