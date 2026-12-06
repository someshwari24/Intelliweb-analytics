
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import "./Websites.css";

const API = (
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000"
).replace(/\/+$/, "");

export function Websites() {

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState("Other");

  const [websites, setWebsites] = useState([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);


  // Get CSRF token from cookies
  function getCsrfToken() {

    const cookie = document.cookie
      .split("; ")
      .find(row =>
        row.startsWith("csrf_access_token=")
      );

    return cookie
      ? decodeURIComponent(cookie.split("=")[1])
      : "";

  }


  // Request headers
  function headers() {

    return {
      "Content-Type": "application/json",
      "X-CSRF-TOKEN": getCsrfToken()
    };

  }


  // Get all registered websites
  async function getWebsites() {

    try {

      const res = await fetch(
        `${API}/api/websites`,
        {
          method: "GET",
          credentials: "include",
          headers: headers()
        }
      );

      const data = await res.json();

      if (res.ok) {

        setWebsites(data);

      } else {

        setMessage(
          data.message ||
          data.msg ||
          "Unable to load websites"
        );

      }

    } catch (error) {

      console.error(error);
      setMessage("Unable to connect to server");

    }

  }


  // Fetch websites when page loads
  useEffect(() => {

    getWebsites();

  }, []);


  // Register a new website
  async function registerWebsite(e) {

    e.preventDefault();

    setLoading(true);
    setMessage("");

    try {

      const res = await fetch(
        `${API}/api/websites/register`,
        {
          method: "POST",

          credentials: "include",

          headers: headers(),

          body: JSON.stringify({
            websiteName: name,
            websiteUrl: url,
            category: category
          })
        }
      );

      const data = await res.json();

      setMessage(
        data.message ||
        data.msg ||
        "Registration failed"
      );

      if (res.ok) {

        setName("");
        setUrl("");
        setCategory("Other");

        await getWebsites();

      }

    } catch (error) {

      console.error(error);
      setMessage("Server connection failed");

    } finally {

      setLoading(false);

    }

  }


  // Generate website tracking script
  function trackingCode(website) {

    return `<script
  src="${API}/tracker.js"
  data-website-id="${website._id}"
  data-verification-token="${website.verificationToken}">
</script>`;

  }


  // Copy tracking script
  async function copyCode(website) {

    try {

      await navigator.clipboard.writeText(
        trackingCode(website)
      );

      setMessage("Tracking code copied successfully");

    } catch (error) {

      console.error(error);
      setMessage("Please copy the code manually");

    }

  }


  // Verify website ownership
  async function verifyWebsite(id) {

    setLoading(true);
    setMessage("");

    try {

      const res = await fetch(
        `${API}/api/websites/${id}/verify`,
        {
          method: "POST",
          credentials: "include",
          headers: headers()
        }
      );

      const data = await res.json();

      setMessage(
        data.message ||
        data.msg ||
        "Verification failed"
      );

      if (res.ok) {

        await getWebsites();

      }

    } catch (error) {

      console.error(error);
      setMessage("Website verification failed");

    } finally {

      setLoading(false);

    }

  }


  // Delete registered website
  async function deleteWebsite(id) {

    const confirmed = window.confirm(
      "Are you sure you want to delete this website?"
    );

    if (!confirmed) {

      return;

    }

    setLoading(true);
    setMessage("");

    try {

      const res = await fetch(
        `${API}/api/websites/${id}`,
        {
          method: "DELETE",
          credentials: "include",
          headers: headers()
        }
      );

      const data = await res.json();

      setMessage(
        data.message ||
        data.msg ||
        "Unable to delete website"
      );

      if (res.ok) {

        await getWebsites();

      }

    } catch (error) {

      console.error(error);
      setMessage("Unable to delete website");

    } finally {

      setLoading(false);

    }

  }


  return (

    <div className="website-container">

      {/* Page Header */}

      <div className="website-header">

        <h1>Website Management</h1>

        <Link
          to="/dashboard"
          className="back-link"
        >
          Back to Dashboard
        </Link>

      </div>

      <p>
        Register and verify your websites
        to start traffic monitoring.
      </p>


      {/* Website Registration Form */}

      <form
        className="website-form"
        onSubmit={registerWebsite}
      >

        <h2>Register Website</h2>

        <label htmlFor="websiteName">
          Website Name
        </label>

        <input
          id="websiteName"
          type="text"
          placeholder="Enter website name"
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={100}
          required
        />


        <label htmlFor="websiteUrl">
          Website URL
        </label>

        <input
          id="websiteUrl"
          type="url"
          placeholder="https://example.com"
          value={url}
          onChange={e => setUrl(e.target.value)}
          maxLength={2048}
          required
        />


        <label htmlFor="category">
          Website Category
        </label>

        <select
          id="category"
          value={category}
          onChange={e => setCategory(e.target.value)}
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


      {/* Display Success or Error Message */}

      {message && (

        <p
          className="website-message"
          role="status"
        >
          {message}
        </p>

      )}


      {/* Registered Websites */}

      <h2>My Websites ({websites.length})</h2>

      {websites.length === 0 && (

        <p>No websites registered yet.</p>

      )}


      {websites.map(website => (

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

          {website.isVerified && website.verifiedAt && (

            <p>

              <strong>Verified At: </strong>

              {new Date(
                website.verifiedAt
              ).toLocaleString()}

            </p>

          )}


          {/* Website Tracking Code */}

          <div className="verification-section">

            <h4>Website Tracking Code</h4>

            <p>
              Copy this code and paste it before
              the closing head tag of your website.
            </p>

            <pre>
              {trackingCode(website)}
            </pre>


            <button
              onClick={() => copyCode(website)}
            >
              Copy Code
            </button>


            {!website.isVerified && (

              <button
                disabled={loading}
                onClick={() =>
                  verifyWebsite(website._id)
                }
              >
                Verify Website
              </button>

            )}

          </div>


          {/* Delete Website */}

          <button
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
