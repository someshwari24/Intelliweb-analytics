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
    const [pendingWebsites, setPendingWebsites] = useState([]);

    const [message, setMessage] = useState("");
    const [messageType, setMessageType] = useState("success");

    const [loading, setLoading] = useState(false);
    const [verifyingId, setVerifyingId] = useState(null);
    const [deletingId, setDeletingId] = useState(null);

    const [listLoading, setListLoading] = useState(true);
    const [listError, setListError] = useState("");

    // ==========================================
    // DISPLAY MESSAGE
    // ==========================================

    const showMessage = (text, type = "success") => {

        setMessage(text);
        setMessageType(type);

    };

    // ==========================================
    // LOAD VERIFIED AND PENDING WEBSITES
    // ==========================================

    const loadWebsites = async () => {

        try {

            setListLoading(true);
            setListError("");

            const [verifiedResponse, pendingResponse] =
                await Promise.all([

                    api.get("/websites"),

                    api.get("/websites/pending")

                ]);

            const verifiedData = Array.isArray(
                verifiedResponse.data
            )
                ? verifiedResponse.data
                : verifiedResponse.data?.websites;

            const pendingData = Array.isArray(
                pendingResponse.data
            )
                ? pendingResponse.data
                : pendingResponse.data?.websites;

            if (
                !Array.isArray(verifiedData) ||
                !Array.isArray(pendingData)
            ) {

                throw new Error("Invalid website list received");

            }

            setWebsites(
                verifiedData.filter(
                    website => website.isVerified === true
                )
            );

            setPendingWebsites(
                pendingData.filter(
                    website => website.isVerified !== true
                )
            );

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

    // ==========================================
    // LOAD WEBSITES ON PAGE OPEN
    // ==========================================

    useEffect(() => {

        loadWebsites();

    }, []);

    // ==========================================
    // GENERATE TRACKING CODE
    // ==========================================

    const generateTrackingCode = async (e) => {

        e.preventDefault();

        setLoading(true);
        setMessage("");

        try {

            const response = await api.post(
                "/websites/register",
                {
                    websiteName: websiteName.trim(),
                    websiteUrl: websiteUrl.trim(),
                    category
                }
            );

            const website = response.data?.website;

            if (!website || !website._id) {

                throw new Error(
                    "Tracking code was not received"
                );

            }

            // Add to pending verification section

            setPendingWebsites(previous => [

                website,

                ...previous.filter(
                    item => item._id !== website._id
                )

            ]);

            showMessage(
                response.data.message ||
                "Tracking code generated successfully"
            );

            // Clear registration form

            setWebsiteName("");
            setWebsiteUrl("");
            setCategory("Other");

            await loadWebsites();

        } catch (error) {

            showMessage(
                error.response?.data?.message ||
                error.message ||
                "Unable to generate tracking code",
                "error"
            );

        } finally {

            setLoading(false);

        }

    };

    // ==========================================
    // GET TRACKING SCRIPT
    // ==========================================

    const trackingCode = (website) => {

        if (website.trackingScript) {

            return website.trackingScript;

        }

        return `<script src="${API}/tracker.js" data-website-id="${website._id}" data-verification-token="${website.verificationToken}" defer></script>`;

    };

    // ==========================================
    // COPY TRACKING CODE
    // ==========================================

    const copyCode = async (website) => {

        try {

            await navigator.clipboard.writeText(
                trackingCode(website)
            );

            showMessage(
                "Tracking code copied successfully"
            );

        } catch {

            showMessage(
                "Unable to copy tracking code. Please copy it manually.",
                "error"
            );

        }

    };

    // ==========================================
    // VERIFY WEBSITE
    // ==========================================

    const verifyWebsite = async (websiteId) => {

        setVerifyingId(websiteId);
        setMessage("");

        try {

            const response = await api.post(
                `/websites/${websiteId}/verify`
            );

            if (
                response.data.isVerified !== true ||
                !response.data.website
            ) {

                throw new Error(
                    "Website verification was unsuccessful"
                );

            }

            const verifiedWebsite = response.data.website;

            // Remove from pending websites

            setPendingWebsites(previous =>

                previous.filter(
                    website => website._id !== websiteId
                )

            );

            // Add to verified websites

            setWebsites(previous => [

                verifiedWebsite,

                ...previous.filter(
                    website => website._id !== websiteId
                )

            ]);

            showMessage(
                "Website verified successfully and added to My Websites!"
            );

            await loadWebsites();

        } catch (error) {

            showMessage(
                error.response?.data?.message ||
                error.message ||
                "Website verification failed",
                "error"
            );

        } finally {

            setVerifyingId(null);

        }

    };

    // ==========================================
    // DELETE OR CANCEL WEBSITE
    // ==========================================

    const deleteWebsite = async (websiteId, isPending = false) => {

        const confirmed = window.confirm(

            isPending

                ? "Are you sure you want to cancel this registration?"

                : "Are you sure you want to delete this website and its traffic data?"

        );

        if (!confirmed) {

            return;

        }

        setDeletingId(websiteId);
        setMessage("");

        try {

            await api.delete(
                `/websites/${websiteId}`
            );

            setWebsites(previous =>

                previous.filter(
                    website => website._id !== websiteId
                )

            );

            setPendingWebsites(previous =>

                previous.filter(
                    website => website._id !== websiteId
                )

            );

            showMessage(

                isPending

                    ? "Pending registration cancelled successfully"

                    : "Website deleted successfully"

            );

            await loadWebsites();

        } catch (error) {

            showMessage(
                error.response?.data?.message ||
                "Unable to delete website",
                "error"
            );

        } finally {

            setDeletingId(null);

        }

    };

    const busy =
        loading ||
        verifyingId !== null ||
        deletingId !== null;

    // ==========================================
    // FRONTEND UI
    // ==========================================

    return (

        <div className="website-container">

            {/* PAGE HEADER */}

            <div className="website-header">

                <h1>Manage Websites</h1>

                <Link
                    to="/dashboard"
                    className="back-link"
                >
                    Back to Dashboard
                </Link>

            </div>

            {/* OPERATION MESSAGE */}

            {message && (

                <div
                    role="status"
                    className={`website-message ${messageType}`}
                >
                    {message}
                </div>

            )}

            {/* REGISTRATION WORKFLOW */}

            <div className="registration-steps">

                <div className="registration-step">
                    <span>1</span>
                    Enter Website Details
                </div>

                <div className="registration-step">
                    <span>2</span>
                    Generate Tracking Code
                </div>

                <div className="registration-step">
                    <span>3</span>
                    Verify Website
                </div>

                <div className="registration-step">
                    <span>4</span>
                    Start Monitoring
                </div>

            </div>

            {/* WEBSITE REGISTRATION FORM */}

            <form
                className="website-form"
                onSubmit={generateTrackingCode}
            >

                <h2>Add New Website</h2>

                <p>
                    Enter your website details to generate
                    a unique tracking code.
                </p>

                <label htmlFor="websiteName">
                    Website Name
                </label>

                <input
                    id="websiteName"
                    type="text"
                    placeholder="Enter website name"
                    value={websiteName}
                    onChange={(e) =>
                        setWebsiteName(e.target.value)
                    }
                    maxLength={200}
                    required
                />

                <label htmlFor="websiteUrl">
                    Website URL
                </label>

                <input
                    id="websiteUrl"
                    type="url"
                    placeholder="https://example.com"
                    value={websiteUrl}
                    onChange={(e) =>
                        setWebsiteUrl(e.target.value)
                    }
                    maxLength={2048}
                    required
                />

                <label htmlFor="category">
                    Category
                </label>

                <select
                    id="category"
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
                    className="generate-btn"
                    disabled={busy || listLoading}
                >

                    {loading

                        ? "Generating Tracking Code..."

                        : "Generate Tracking Code"

                    }

                </button>

            </form>

            {/* LIST LOADING */}

            {listLoading && (

                <p>Loading websites...</p>

            )}

            {/* LIST ERROR */}

            {listError && (

                <div className="website-message error">

                    <p>{listError}</p>

                    <button
                        type="button"
                        onClick={loadWebsites}
                        disabled={listLoading || busy}
                    >
                        Retry
                    </button>

                </div>

            )}

            {/* PENDING VERIFICATION SECTION */}

            {pendingWebsites.length > 0 && (

                <section className="pending-section">

                    <h2>
                        Pending Verification
                        ({pendingWebsites.length})
                    </h2>

                    <p>
                        Install the generated tracking code
                        and verify your website to complete
                        registration.
                    </p>

                    {pendingWebsites.map((website) => (

                        <div
                            className="website-card pending-card"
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

                            <span className="pending">
                                Pending Verification
                            </span>

                            {/* TRACKING CODE */}

                            <div className="verification-section">

                                <h4>Your Tracking Code</h4>

                                <pre>
                                    {trackingCode(website)}
                                </pre>

                                <button
                                    type="button"
                                    className="copy-btn"
                                    onClick={() =>
                                        copyCode(website)
                                    }
                                >
                                    Copy Tracking Code
                                </button>

                                {/* INSTALLATION INSTRUCTIONS */}

                                <div className="installation-guide">

                                    <h4>
                                        Installation Instructions
                                    </h4>

                                    <ol>

                                        <li>
                                            Copy the tracking code.
                                        </li>

                                        <li>
                                            Open your website's
                                            HTML file.
                                        </li>

                                        <li>
                                            Paste the code inside
                                            the head section.
                                        </li>

                                        <li>
                                            Add it to all pages
                                            you want to monitor.
                                        </li>

                                        <li>
                                            Save and redeploy
                                            your website.
                                        </li>

                                        <li>
                                            Click Verify Website.
                                        </li>

                                    </ol>

                                </div>

                                {/* VERIFY BUTTON */}

                                <button
                                    type="button"
                                    className="verify-btn"
                                    disabled={busy || listLoading}
                                    onClick={() =>
                                        verifyWebsite(
                                            website._id
                                        )
                                    }
                                >

                                    {verifyingId === website._id

                                        ? "Verifying Website..."

                                        : "Verify Website"

                                    }

                                </button>

                                {/* CANCEL REGISTRATION */}

                                <button
                                    type="button"
                                    className="delete-btn"
                                    disabled={busy || listLoading}
                                    onClick={() =>
                                        deleteWebsite(
                                            website._id,
                                            true
                                        )
                                    }
                                >

                                    {deletingId === website._id

                                        ? "Cancelling..."

                                        : "Cancel Registration"

                                    }

                                </button>

                            </div>

                        </div>

                    ))}

                </section>

            )}

            {/* VERIFIED WEBSITES SECTION */}

            <section className="registered-section">

                <h2>

                    My Websites (

                    {listLoading || listError

                        ? "--"

                        : websites.length

                    })

                </h2>

                <p>
                    Successfully verified websites
                    available for traffic monitoring.
                </p>

                {!listLoading &&
                    !listError &&
                    websites.length === 0 && (

                        <div className="empty-websites">

                            <h3>No verified websites yet</h3>

                            <p>
                                Generate tracking code and
                                verify your website to
                                start monitoring.
                            </p>

                        </div>

                    )}

                {websites.map((website) => (

                    <div
                        className="website-card verified-card"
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

                        <span className="verified">
                            Verified
                        </span>

                        {website.verifiedAt && (

                            <p>

                                <strong>Verified At: </strong>

                                {new Date(
                                    website.verifiedAt
                                ).toLocaleString()}

                            </p>

                        )}

                        {/* TRACKING CODE */}

                        <details className="tracking-details">

                            <summary>
                                View Tracking Code
                            </summary>

                            <div className="verification-section">

                                <pre>
                                    {trackingCode(website)}
                                </pre>

                                <button
                                    type="button"
                                    className="copy-btn"
                                    onClick={() =>
                                        copyCode(website)
                                    }
                                >
                                    Copy Tracking Code
                                </button>

                            </div>

                        </details>

                        {/* WEBSITE ACTIONS */}

                        <div className="website-actions">

                            <Link
                                to={`/analytics?websiteId=${website._id}`}
                                className="analytics-btn"
                            >
                                View Analytics
                            </Link>

                            <button
                                type="button"
                                className="delete-btn"
                                disabled={busy || listLoading}
                                onClick={() =>
                                    deleteWebsite(
                                        website._id
                                    )
                                }
                            >

                                {deletingId === website._id

                                    ? "Deleting..."

                                    : "Delete Website"

                                }

                            </button>

                        </div>

                    </div>

                ))}

            </section>

        </div>

    );

}

export default Websites;