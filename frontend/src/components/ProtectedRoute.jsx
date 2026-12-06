
import { useState, useEffect } from "react";
import { Navigate } from "react-router-dom";
import api from "../api";

function ProtectedRoute({ children }) {

  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {

    async function checkAuthentication() {

      try {

        const response = await api.get("/me");

        setUser(response.data);

      } catch (err) {

        setUser(null);

        if (
          !err.response ||
          err.response.status >= 500
        ) {
          setError("Unable to connect to the server.");
        }

      } finally {
        setLoading(false);
      }
    }

    checkAuthentication();

  }, []);

  if (loading) {
    return (
      <div className="text-center mt-5">
        Checking authentication...
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center mt-5">
        {error}
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children(user);
}

export default ProtectedRoute;
