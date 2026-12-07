import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import axios from "axios";
import { useAuth } from "@/components/auth/AuthProvider";
import { REGISTER } from "@/constants/testIds/auth";
import { safeNextPath, withNextParam } from "@/lib/authRedirect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

/** Keep only the 10-digit national number. +91 is shown separately and is not typed. */
function nationalMobileDigits(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("91") && digits.length > 10) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length > 10) digits = digits.slice(1);
  return digits.slice(0, 10);
}

function validateMobile(raw) {
  const digits = nationalMobileDigits(raw);
  if (!digits) return { error: "Mobile number is required", digits: "" };
  if (digits.length !== 10) return { error: "Enter the 10 digits after +91", digits: "" };
  if (!/^[6-9]/.test(digits)) return { error: "Mobile number must start with 6, 7, 8, or 9", digits: "" };
  if (/^(\d)\1{9}$/.test(digits)) return { error: "Enter a real mobile number", digits: "" };
  return { error: "", digits };
}

export default function SignUpPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const nextPath = safeNextPath(params.get("next"), "/");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [range, setRange] = useState("");
  const [unit, setUnit] = useState("");
  const [mobile, setMobile] = useState("");
  const [mobileError, setMobileError] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [options, setOptions] = useState({ ranges: [], units: [] });
  const [optionsError, setOptionsError] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    axios.get(`${API}/signup/options`)
      .then(({ data }) => setOptions({ ranges: data.ranges || [], units: data.units || [] }))
      .catch(() => setOptionsError("Could not load ranges and units. Refresh and try again."));
  }, []);

  const unitsForRange = useMemo(
    () => options.units.filter((item) => item.range === range).map((item) => item.unit),
    [options.units, range],
  );

  const onRange = (value) => {
    setRange(value);
    setUnit("");
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const mobileCheck = validateMobile(mobile);
    setMobileError(mobileCheck.error);
    if (!range) {
      setError("Select your range");
      return;
    }
    if (!unit) {
      setError("Select your unit");
      return;
    }
    if (mobileCheck.error) return;
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    setBusy(true);
    try {
      const data = await register({
        email,
        password,
        name,
        range,
        unit,
        mobile: mobileCheck.digits,
      });
      if (data.access_token) {
        navigate(nextPath, { replace: true });
        return;
      }
      setDone(data.message || "Registration received. Wait for administrator approval before signing in.");
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : err?.message || "Registration failed");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="w-full max-w-sm space-y-5" data-testid="sign-up-pending">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-slate-900">Awaiting Approval</h1>
          <p className="text-sm text-slate-600 mt-3 leading-relaxed">{done}</p>
        </div>
        <Button asChild className="w-full rounded-sm" data-testid="sign-up-go-sign-in">
          <Link to={withNextParam("/sign-in", nextPath)}>Go to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="w-full max-w-xl space-y-5" data-testid="sign-up-form">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-semibold text-slate-900">Create Account</h1>
        <p className="text-sm text-slate-500 mt-1">
          After you register, an administrator must approve your account before you can sign in.
        </p>
      </div>
      {(error || optionsError) && (
        <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-sm" data-testid="sign-up-error">
          {error || optionsError}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
      <div className="space-y-2">
        <Label htmlFor="sign-up-name">Name</Label>
        <Input
          id="sign-up-name"
          type="text"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-sm"
          data-testid={REGISTER.nameInput}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="sign-up-email">Email</Label>
        <Input
          id="sign-up-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-sm"
          data-testid={REGISTER.emailInput}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="sign-up-range">Range</Label>
        <select
          id="sign-up-range"
          required
          value={range}
          onChange={(e) => onRange(e.target.value)}
          className="flex h-9 w-full rounded-sm border border-input bg-white px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50"
          data-testid={REGISTER.rangeSelect}
        >
          <option value="">Select range</option>
          {options.ranges.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="sign-up-unit">Unit</Label>
        <select
          id="sign-up-unit"
          required
          value={unit}
          disabled={!range}
          onChange={(e) => setUnit(e.target.value)}
          className="flex h-9 w-full rounded-sm border border-input bg-white px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50 disabled:opacity-50"
          data-testid={REGISTER.unitSelect}
        >
          <option value="">{range ? "Select unit" : "Select a range first"}</option>
          {unitsForRange.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="sign-up-mobile">Mobile number</Label>
        <div className="flex items-stretch">
          <span className="inline-flex items-center rounded-l-sm border border-r-0 border-input bg-slate-50 px-3 text-sm font-medium text-slate-700 select-none">
            +91
          </span>
          <Input
            id="sign-up-mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            required
            placeholder="10-digit number"
            maxLength={10}
            value={mobile}
            onChange={(e) => {
              const digits = nationalMobileDigits(e.target.value);
              setMobile(digits);
              if (mobileError) setMobileError(validateMobile(digits).error);
            }}
            onBlur={() => setMobileError(validateMobile(mobile).error)}
            className="rounded-l-none rounded-r-sm"
            data-testid={REGISTER.mobileInput}
            aria-invalid={mobileError ? "true" : "false"}
          />
        </div>
        {mobileError ? (
          <p className="text-xs text-rose-700" data-testid="register-mobile-error">{mobileError}</p>
        ) : (
          <p className="text-xs text-slate-500">Enter the 10 digits after +91. It must start with 6, 7, 8, or 9.</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="sign-up-password">Password</Label>
        <Input
          id="sign-up-password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-sm"
          data-testid={REGISTER.passwordInput}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="sign-up-confirm">Confirm password</Label>
        <Input
          id="sign-up-confirm"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="rounded-sm"
          data-testid={REGISTER.passwordConfirmInput}
        />
      </div>
      </div>
      <Button type="submit" disabled={busy || !!optionsError} className="w-full rounded-sm" data-testid={REGISTER.submitButton}>
        {busy ? "Submitting…" : "Register"}
      </Button>
      <p className="text-sm text-slate-500 text-center">
        Already have an account?{" "}
        <Link to={withNextParam("/sign-in", nextPath)} className="text-brand-navy hover:underline font-medium" data-testid={REGISTER.loginLink}>
          Sign In
        </Link>
      </p>
    </form>
  );
}
