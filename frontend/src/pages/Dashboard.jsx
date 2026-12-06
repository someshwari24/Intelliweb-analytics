
import { useState } from "react";
//import { useNavigate } from "react-router-dom";
import api from "../api";
import { Link, useNavigate } from "react-router-dom";

function Dashboard({ user }) {

  const navigate = useNavigate();
  const [error, setError] = useState("");

  async function handleLogout() {

    try {

      await api.post("/logout");

      navigate("/login", { replace: true });

    } catch (err) {

      if (
        err.response?.status === 401 ||
        err.response?.status === 422
      ) {
        navigate("/login", { replace: true });
      } else {
        setError("Logout failed. Please try again.");
      }
    }
  }

  return (

    <div className="dashboard">

      <nav className="dashboard-nav">

        <h3 className="m-0">IntelliWeb Analytics</h3>

        <button
          className="btn btn-outline-light"
          onClick={handleLogout}
        >
          Logout
        </button>

      </nav>

      <main className="container py-5">

        {error && (
          <div className="alert alert-danger">
            {error}
          </div>
        )}

        <h2>Welcome, {user.name}!</h2>

        <p className="text-muted">
          Monitor, analyze and predict your website traffic.
        </p>

        <div className="card p-4 mb-4">

          <h4>Account Information</h4>

          <p>
            <strong>Name:</strong> {user.name}
          </p>

          <p>
            <strong>Username:</strong> {user.username}
          </p>

          <p className="mb-0">
            <strong>Email:</strong> {user.email}
          </p>

        </div>

        <div className="row g-3">

          <div className="col-md-3">
            <div className="metric-card">
              <h6>Registered Websites</h6>
              <h2>0</h2>
            </div>
          </div>

          <div className="col-md-3">
            <div className="metric-card">
              <h6>Total Visitors</h6>
              <h2>--</h2>
            </div>
          </div>

          <div className="col-md-3">
            <div className="metric-card">
              <h6>Predicted Traffic</h6>
              <h2>--</h2>
            </div>
          </div>

          <div className="col-md-3">
            <div className="metric-card">
              <h6>Active Alerts</h6>
              <h2>--</h2>
            </div>
          </div>

        </div>

        <div className="card p-4 mt-4">

          <h4>My Websites</h4>

          <p className="text-muted">
            No websites registered yet.
          </p>

          <button
            className="btn btn-primary"
            disabled
          >
            Add Website - Coming in Phase 2
          </button>

        </div>

      </main>

    </div>
  );
}

export function Dashboard({ user }) {

  const navigate = useNavigate();


  function logout() {

    localStorage.removeItem("token");

    navigate("/login", { replace: true });

  }


  return (

    <div className="dashboard">

      <h1>IntelliWeb Analytics</h1>

      <h2>Welcome, {user?.name || "User"}</h2>

      <p>
        AI-Powered Web Traffic Analysis
        and Predictive Monitoring System
      </p>

      <div className="dashboard-menu">

        <Link to="/websites">

          <button>Manage Websites</button>

        </Link>

        <button onClick={logout}>
          Logout
        </button>

      </div>

    </div>

  );

}

export default Dashboard;
