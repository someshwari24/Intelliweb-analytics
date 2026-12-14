import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";
import AuthLayout, { PasswordField } from "../components/AuthLayout";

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

  return <AuthLayout signup={true}>
    
    {error && <div className="iw-message" role="alert">{error}</div>}
    <form onSubmit={handleSubmit}><div className="iw-field"><label htmlFor="name">Full name</label><input id="name" name="name" type="text" autoComplete="name" value={form.name} onChange={handleChange} required /></div>
<div className="iw-field"><label htmlFor="username">Username</label><input id="username" name="username" type="text" autoComplete="username" value={form.username} onChange={handleChange} required /></div>
<div className="iw-field"><label htmlFor="email">Email address</label><input id="email" name="email" type="email" autoComplete="email" value={form.email} onChange={handleChange} required /></div><PasswordField name="password" label="Password" value={form.password} onChange={handleChange} signup={true}/><p className="iw-hint">Use at least 8 characters.</p><PasswordField name="confirmPassword" label="Confirm password" value={form.confirmPassword} onChange={handleChange} signup />
    <button className="iw-submit" type="submit" disabled={loading}>{loading ? "Creating account…" : "Create account"}</button></form>
    <p className="iw-switch">Already have an account? <Link to="/login">Sign in</Link></p>
  </AuthLayout>;
}
export default Signup;
