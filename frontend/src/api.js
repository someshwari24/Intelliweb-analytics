import axios from "axios";

// Automatically use the correct backend URL
const API_BASE_URL = import.meta.env.DEV
    ? "http://localhost:5000/api"
    : "/api";

// Create Axios instance
const api = axios.create({

    baseURL: API_BASE_URL,

    // Allow JWT authentication cookies
    withCredentials: true,

    // CSRF protection
    xsrfCookieName: "csrf_token",

    xsrfHeaderName: "X-CSRF-Token",

    withXSRFToken: true

});

export default api;