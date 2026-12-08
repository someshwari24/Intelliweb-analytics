import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";

function Signup() {

  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    username: "",
    email: "",
    password: "",
    confirmPassword: ""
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

    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    if (form.password.length < 8) {
      setError("Password must contain at least 8 characters");
      return;
    }

    setLoading(true);

    try {

      await api.post("/signup", form);

      navigate("/login", {
        replace: true,
        state: {
          message: "Registration successful. Please login."
        }
      });

    } catch (err) {

      setError(
        err.response?.data?.message ||
        "Unable to register. Please try again."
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
          Create Account
        </h4>

        {error && (
          <div className="alert alert-danger">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>

          <label className="form-label">
            Full Name
          </label>

          <input
            type="text"
            name="name"
            className="form-control mb-3"
            placeholder="Enter your full name"
            value={form.name}
            onChange={handleChange}
            required
          />

          <label className="form-label">
            Username
          </label>

          <input
            type="text"
            name="username"
            className="form-control mb-3"
            placeholder="Choose a username"
            value={form.username}
            onChange={handleChange}
            required
          />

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
            className="form-control mb-3"
            placeholder="Minimum 8 characters"
            value={form.password}
            onChange={handleChange}
            minLength={8}
            maxLength={128}
            required
          />

          <label className="form-label">
            Confirm Password
          </label>

          <input
            type="password"
            name="confirmPassword"
            className="form-control mb-4"
            placeholder="Re-enter your password"
            value={form.confirmPassword}
            onChange={handleChange}
            required
          />

          <button
            type="submit"
            className="btn btn-primary w-100"
            disabled={loading}
          >
            {loading ? "Registering..." : "Sign Up"}
          </button>

        </form>

        <p className="text-center mt-3 mb-0">
          Already have an account?{" "}
          <Link to="/login">Login</Link>
        </p>

      </div>

    </div>
  );
}

export default Signup;