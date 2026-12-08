import { useState } from "react";
import {
  Link,
  useNavigate,
  useLocation
} from "react-router-dom";

import api from "../api";

function Login() {

  const navigate = useNavigate();
  const location = useLocation();

  const [form, setForm] = useState({
    email: "",
    password: ""
  });

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function handleChange(e) {
    setForm({
      ...form,
      [e.target.name]: e.target.value
    });
  }

  async function handleSubmit(e) {

    e.preventDefault();
    setError("");
    setLoading(true);

    try {

      await api.post("/login", form);

      navigate("/dashboard", { replace: true });

    } catch (err) {

      setError(
        err.response?.data?.message ||
        "Unable to login. Please try again."
      );

    } finally {
      setLoading(false);
    }
  }

  return (

    <div className="auth-container">

      <div className="auth-card">

        <h2 className="brand">
          IntelliWeb Analytics
        </h2>

        <p className="text-center text-muted">
          AI-Powered Web Traffic Analysis
        </p>

        <h4 className="text-center mb-4">
          Welcome Back
        </h4>

        {location.state?.message && (
          <div className="alert alert-success">
            {location.state.message}
          </div>
        )}

        {error && (
          <div className="alert alert-danger">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>

          <label className="form-label">
            Email
          </label>

          <input
            type="email"
            name="email"
            className="form-control mb-3"
            placeholder="Enter your email"
            value={form.email}
            onChange={handleChange}
            required
          />

          <label className="form-label">
            Password
          </label>

          <input
            type="password"
            name="password"
            className="form-control mb-4"
            placeholder="Enter your password"
            value={form.password}
            onChange={handleChange}
            required
          />

          <button
            type="submit"
            className="btn btn-primary w-100"
            disabled={loading}
          >
            {loading ? "Logging in..." : "Login"}
          </button>

        </form>

        <p className="text-center mt-3 mb-0">
          Don't have an account?{" "}
          <Link to="/signup">Sign Up</Link>
        </p>

      </div>

    </div>
  );
}

export default Login;