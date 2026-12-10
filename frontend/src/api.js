import axios from "axios";

const api = axios.create({
    baseURL: "http://localhost:5000/api",
    withCredentials: true,
    xsrfCookieName: "csrf_token",
    xsrfHeaderName: "X-CSRF-Token",
    withXSRFToken: true
});

export default api;