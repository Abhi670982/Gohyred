import type { Metadata } from "next";
import { ServicesHeader } from "../sections-static";
import { ContactForm } from "./contact-form";

export const metadata: Metadata = {
  title: "Contact Us — Gohyred Services",
  description: "Tell us what you're looking to build, improve, or scale.",
};

export default function ServicesContactPage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <ServicesHeader />
      <main className="flex-1">
        <section className="relative overflow-hidden border-b border-border/60 bg-card/40">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
            <div className="text-center mb-12">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-foreground mb-4">
                Let&apos;s Build Something Together
              </h1>
              <p className="text-lg text-muted-foreground">
                Tell us what you&apos;re looking to build, improve, or scale. Share a few details and our team will get back to you.
              </p>
            </div>
            
            <div className="card-premium rounded-2xl p-6 sm:p-10 border border-border/60 shadow-xl bg-card">
              <ContactForm />
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t border-border/60 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center text-sm text-muted-foreground">
          © {new Date().getFullYear()} Gohyred. Built by the Gohyred product team.
        </div>
      </footer>
    </div>
  );
}
