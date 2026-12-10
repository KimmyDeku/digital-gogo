import { Mark } from "@/components/ui/icons";
import { AuthSky } from "@/components/auth/AuthSky";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <AuthSky />
      <main className="auth-card">
        <div className="auth-brand"><Mark size={34} /><div><b>Digital Gogo</b><span>Wisdom at your fingertips.</span></div></div>
        {children}
      </main>
      <p className="auth-foot">Your conversations, tasks and files are private to your account.</p>
    </div>
  );
}
