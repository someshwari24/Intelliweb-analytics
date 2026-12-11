import { useState } from "react";
import {
  Link,
  useNavigate,
  useLocation
} from "react-router-dom";

import api from "../api";
import AuthLayout, { PasswordField } from "../components/AuthLayout";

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

  return <AuthLayout signup={false}>
    {location.state?.message && <div className="iw-message success" role="status">{location.state.message}</div>}
    {error && <div className="iw-message" role="alert">{error}</div>}
    <form onSubmit={handleSubmit}><div className="iw-field"><label htmlFor="email">Email address</label><input id="email" name="email" type="email" autoComplete="email" value={form.email} onChange={handleChange} required /></div><PasswordField name="password" label="Password" value={form.password} onChange={handleChange} signup={false}/>
    <button className="iw-submit" type="submit" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button></form>
    <p className="iw-switch">New to IntelliWeb? <Link to="/signup">Create account</Link></p>
  </AuthLayout>;
}
export default Login;
