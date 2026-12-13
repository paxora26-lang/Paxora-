import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export default function TermsOfService() {
  return (
    <div className="min-h-screen w-full overflow-x-clip bg-background">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-16">
        <Link to="/" data-compact="true" className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline mb-6">
          <ArrowLeft className="h-4 w-4" />
          Back to Home
        </Link>
        <h1 className="text-3xl font-bold text-foreground mb-2">Terms of Service</h1>
        <p className="text-sm text-muted-foreground mb-8">Last updated: August 2026</p>

        <div className="prose prose-sm max-w-none space-y-6 text-foreground">
          <section>
            <h2 className="text-xl font-semibold mb-2">1. Acceptance of Terms</h2>
            <p className="text-muted-foreground">
              By accessing or using PaxoraEdu, you agree to be bound by these Terms of Service. If you do not
              agree, please do not use the service.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">2. Description of Service</h2>
            <p className="text-muted-foreground">
              PaxoraEdu is a multi-tenant school management platform providing tools for student and staff
              management, academic reporting, attendance tracking, communication, and analytics for educational
              institutions.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">3. User Accounts</h2>
            <ul className="list-disc pl-6 space-y-1 text-muted-foreground">
              <li>Accounts are created by your school's administrator. You are responsible for keeping your login credentials secure.</li>
              <li>You must not share your account with others or access accounts that do not belong to you.</li>
              <li>Each school's data is isolated; users may only access data within their assigned school and branch.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">4. Acceptable Use</h2>
            <p className="text-muted-foreground mb-2">You agree not to:</p>
            <ul className="list-disc pl-6 space-y-1 text-muted-foreground">
              <li>Use the service for any unlawful purpose.</li>
              <li>Attempt to access data belonging to another school or unauthorized users.</li>
              <li>Upload malicious content or interfere with the service's operation.</li>
              <li>Misuse communication features to send spam or unauthorized messages.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">5. Data and Content</h2>
            <p className="text-muted-foreground">
              You retain ownership of the data you enter into the service. We process and store this data on
              your behalf solely to provide the service. Schools are responsible for the accuracy and lawfulness
              of the data they enter.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">6. Subscription and Access</h2>
            <p className="text-muted-foreground">
              Access to features is governed by your school's subscription plan. The platform owner reserves
              the right to suspend access if a subscription expires or if these Terms are violated.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">7. Limitation of Liability</h2>
            <p className="text-muted-foreground">
              The service is provided without warranties of any kind. We are not liable for indirect, incidental,
              or consequential damages arising from the use of the service.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">8. Changes to Terms</h2>
            <p className="text-muted-foreground">
              We may update these Terms from time to time. Continued use of the service after changes constitutes
              acceptance of the revised Terms.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">9. Contact</h2>
            <p className="text-muted-foreground">
              For questions about these Terms, please contact your school administrator or the platform operator.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}