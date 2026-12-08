import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import "./Websites.css";

const API = (
    import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

export function Websites() {

    const [websiteName, setWebsiteName] = useState("");
    const [websiteUrl, setWebsiteUrl] = useState("");
    const [category, setCategory] = useState("Other");

    const [websites, setWebsites] = useState([]);
    const [message, setMessage] = useState("");
    const [loading, setLoading] = useState(false);

    // Retrieve registered websites
    const loadWebsites = async () => {

        try {

            const response = await api.get("/websites");

            if (Array.isArray(response.data)) {
                setWebsites(response.data);
            } else {
                setMessage("Invalid website list received");
            }

        } catch (error) {

            setMessage(
                error.response?.data?.message ||
                "Unable to load websites"
            );

        }
    };

    useEffect(() => {
        loadWebsites();
    }, []);

    // Register website
    const registerWebsite = async (e) => {

        e.preventDefault();

        setLoading(true);
        setMessage("");

        try {

            const response = await api.post(
                "/websites/register",
                {
                    websiteName,
                    websiteUrl,
                    category
                }
            );

            setMessage(response.data.message);

            setWebsiteName("");
            setWebsiteUrl("");
            setCategory("Other");

            await loadWebsites();

        } catch (error) {

            setMessage(
                error.response?.data?.message ||
                "Website registration failed"
            );

        } finally {

            setLoading(false);

        }
    };

    // Generate tracking script
    const trackingCode = (website) => {

        return `<script src="${API}/tracker.js" data-website-id="${website._id}" data-verification-token="${website.verificationToken}"></script>`;

    };

    // Copy tracking script
    const copyCode = async (website) => {

        try {

            await navigator.clipboard.writeText(
                trackingCode(website)
            );

            setMessage("Tracking code copied successfully");

        } catch {

            setMessage("Unable to copy tracking code");

        }
    };

    // Verify website
    const verifyWebsite = async (websiteId) => {

        setLoading(true);
        setMessage("");

        try {

            const response = await api.post(
                `/websites/${websiteId}/verify`
            );

            setMessage(response.data.message);

            await loadWebsites();

        } catch (error) {

            setMessage(
                error.response?.data?.message ||
                "Website verification failed"
            );

        } finally {

            setLoading(false);

        }
    };

    // Delete website
    const deleteWebsite = async (websiteId) => {

        const confirmed = window.confirm(
            "Are you sure you want to delete this website?"
        );

        if (!confirmed) {
            return;
        }

        setLoading(true);
        setMessage("");

        try {

            const response = await api.delete(
                `/websites/${websiteId}`
            );

            setMessage(response.data.message);

            await loadWebsites();

        } catch (error) {

            setMessage(
                error.response?.data?.message ||
                "Unable to delete website"
            );

        } finally {

            setLoading(false);

        }
    };

    return (

        <div className="website-container">

            <div className="website-header">

                <h1>Manage Websites</h1>

                <Link
                    to="/dashboard"
                    className="back-link"
                >
                    Back to Dashboard
                </Link>

            </div>

            {message && (
                <div className="website-message">
                    {message}
                </div>
            )}

            <form
                className="website-form"
                onSubmit={registerWebsite}
            >

                <h2>Register New Website</h2>

                <label>Website Name</label>

                <input
                    type="text"
                    placeholder="Enter website name"
                    value={websiteName}
                    onChange={(e) =>
                        setWebsiteName(e.target.value)
                    }
                    required
                />

                <label>Website URL</label>

                <input
                    type="url"
                    placeholder="https://example.com"
                    value={websiteUrl}
                    onChange={(e) =>
                        setWebsiteUrl(e.target.value)
                    }
                    required
                />

                <label>Category</label>

                <select
                    value={category}
                    onChange={(e) =>
                        setCategory(e.target.value)
                    }
                >
                    <option>Other</option>
                    <option>E-Commerce</option>
                    <option>Education</option>
                    <option>Business</option>
                    <option>Blog</option>
                    <option>Portfolio</option>
                </select>

                <button
                    type="submit"
                    disabled={loading}
                >
                    {loading
                        ? "Please wait..."
                        : "Register Website"}
                </button>

            </form>

            <h2>Registered Websites ({websites.length})</h2>

            {websites.length === 0 && (
                <p>No websites registered yet.</p>
            )}

            {websites.map((website) => (

                <div
                    className="website-card"
                    key={website._id}
                >

                    <h3>{website.websiteName}</h3>

                    <p>
                        <strong>URL: </strong>

                        <a
                            href={website.websiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {website.websiteUrl}
                        </a>
                    </p>

                    <p>
                        <strong>Category: </strong>
                        {website.category}
                    </p>

                    <p>
                        <strong>Website ID: </strong>
                        {website._id}
                    </p>

                    <span
                        className={
                            website.isVerified
                                ? "verified"
                                : "pending"
                        }
                    >
                        {website.isVerified
                            ? "Verified"
                            : "Pending Verification"}
                    </span>

                    {website.isVerified &&
                        website.verifiedAt && (

                        <p>
                            <strong>Verified At: </strong>

                            {new Date(
                                website.verifiedAt
                            ).toLocaleString()}
                        </p>

                    )}

                    <div className="verification-section">

                        <h4>Tracking Code</h4>

                        <p>
                            Copy and paste this script into
                            your website's HTML head section.
                        </p>

                        <pre>
                            {trackingCode(website)}
                        </pre>

                        <button
                            type="button"
                            onClick={() => copyCode(website)}
                        >
                            Copy Tracking Code
                        </button>

                        {!website.isVerified && (

                            <button
                                type="button"
                                disabled={loading}
                                onClick={() =>
                                    verifyWebsite(website._id)
                                }
                            >
                                Verify Website
                            </button>

                        )}

                    </div>

                    <button
                        type="button"
                        className="delete-btn"
                        disabled={loading}
                        onClick={() =>
                            deleteWebsite(website._id)
                        }
                    >
                        Delete Website
                    </button>

                </div>

            ))}

        </div>
    );
}