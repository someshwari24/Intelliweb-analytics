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

    const [listLoading, setListLoading] = useState(true);
    const [listError, setListError] = useState("");

    // Retrieve registered websites
    const loadWebsites = async () => {

        try {

            setListLoading(true);
            setListError("");

            const response = await api.get("/websites");

            // Support both old and new API response formats
            const websiteData = Array.isArray(response.data)
                ? response.data
                : response.data?.websites;

            if (!Array.isArray(websiteData)) {

                throw new Error(
                    "Invalid website list received"
                );

            }

            setWebsites(websiteData);

        } catch (error) {

            setListError(
                error.response?.data?.message ||
                error.message ||
                "Unable to load websites"
            );

        } finally {

            setListLoading(false);

        }
    };

    // Load websites when page opens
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

            setMessage(
                response.data.message ||
                "Website registered successfully"
            );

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

        // Use backend-generated tracking script if available
        if (website.trackingScript) {

            return website.trackingScript;

        }

        return `<script src="${API}/tracker.js" data-website-id="${website._id}" data-verification-token="${website.verificationToken}"></script>`;

    };

    // Copy tracking script
    const copyCode = async (website) => {

        try {

            await navigator.clipboard.writeText(
                trackingCode(website)
            );

            setMessage(
                "Tracking code copied successfully"
            );

        } catch {

            setMessage(
                "Unable to copy tracking code"
            );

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

            setMessage(
                response.data.message ||
                "Website verified successfully"
            );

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

            setMessage(
                response.data.message ||
                "Website deleted successfully"
            );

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

            {/* Page Header */}

            <div className="website-header">

                <h1>Manage Websites</h1>

                <Link
                    to="/dashboard"
                    className="back-link"
                >
                    Back to Dashboard
                </Link>

            </div>

            {/* Operation Message */}

            {message && (

                <div className="website-message">
                    {message}
                </div>

            )}

            {/* Website Registration Form */}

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

            {/* Registered Websites */}

            <h2>
                Registered Websites (
                {listLoading || listError
                    ? "--"
                    : websites.length})
            </h2>

            {/* Loading Message */}

            {listLoading && (

                <p>Loading registered websites...</p>

            )}

            {/* Website List Error */}

            {listError && (

                <div className="website-message">

                    <p>{listError}</p>

                    <button
                        type="button"
                        onClick={loadWebsites}
                        disabled={listLoading}
                    >
                        Retry
                    </button>

                </div>

            )}

            {/* Empty Website List */}

            {!listLoading &&
                !listError &&
                websites.length === 0 && (

                <p>No websites registered yet.</p>

            )}

            {/* Display Registered Websites */}

            {!listLoading &&
                !listError &&
                websites.map((website) => (

                <div
                    className="website-card"
                    key={website._id}
                >

                    <h3>
                        {website.websiteName}
                    </h3>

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

                    {/* Verification Status */}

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

                    {/* Verification Date */}

                    {website.isVerified &&
                        website.verifiedAt && (

                        <p>

                            <strong>
                                Verified At:
                            </strong>{" "}

                            {new Date(
                                website.verifiedAt
                            ).toLocaleString()}

                        </p>

                    )}

                    {/* Tracking Script */}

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
                            onClick={() =>
                                copyCode(website)
                            }
                        >

                            Copy Tracking Code

                        </button>

                        {/* Verify Website */}

                        {!website.isVerified && (

                            <button
                                type="button"
                                disabled={loading}
                                onClick={() =>
                                    verifyWebsite(
                                        website._id
                                    )
                                }
                            >

                                Verify Website

                            </button>

                        )}

                    </div>
                    {website.isVerified && (
    <Link
        to={`/analytics?websiteId=${website._id}`}
        className="btn btn-success me-2"
    >
        View Analytics
    </Link>
)}

                    {/* Delete Website */}
                          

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