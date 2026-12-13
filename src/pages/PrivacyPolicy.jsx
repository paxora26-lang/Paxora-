import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen w-full overflow-x-clip bg-background">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-16">
        <Link to="/" data-compact="true" className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline mb-6">
          <ArrowLeft className="h-4 w-4" />
          Back to Home
        </Link>
        <h1 className="text-3xl font-bold text-foreground mb-2">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground mb-8">Last updated: August 2026</p>

        <div className="prose prose-sm max-w-none space-y-6 text-foreground">
          <section>
            <h2 className="text-xl font-semibold mb-2">1. Introduction</h2>
            <p className="text-muted-foreground">
              This policy explains how PaxoraEdu collects, uses, and protects your information when you use
              our school management platform. By using the service, you agree to the practices described here.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">2. Information We Collect</h2>
            <p className="text-muted-foreground mb-2">We collect the following types of information:</p>
            <ul className="list-disc pl-6 space-y-1 text-muted-foreground">
              <li><strong>Account information:</strong> Names, email addresses, and login credentials for administrators, staff, parents, and students.</li>
              <li><strong>Student records:</strong> Attendance, academic performance, class assignments, and related educational data.</li>
              <li><strong>Communication data:</strong> Messages and notifications sent through the platform.</li>
              <li><strong>Usage data:</strong> Log data, device information, and interaction patterns used for security and improvement.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">3. How We Use Your Information</h2>
            <ul className="list-disc pl-6 space-y-1 text-muted-foreground">
              <li>To provide and maintain the school management service.</li>
              <li>To send notifications, messages, and reports via email and in-app channels.</li>
              <li>To generate academic reports, analytics, and performance insights.</li>
              <li>To ensure data security and enforce isolation between schools.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">4. Data Sharing</h2>
            <p className="text-muted-foreground">
              We do not sell your data. Information is shared only with authorized school personnel within your
              institution and with service providers who help operate the platform under strict confidentiality
              obligations.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">5. Data Security</h2>
            <p className="text-muted-foreground">
              We use encryption, row-level access controls, and tenant isolation to protect your data. Each
              school's data is kept separate and accessible only to authorized users within that school.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">6. Your Rights</h2>
            <p className="text-muted-foreground">
              You may request access to, correction of, or deletion of your personal data by contacting your
              school administrator. Parents and guardians have the right to access their children's educational
              records.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">7. Contact</h2>
            <p className="text-muted-foreground">
              For privacy questions or requests, please contact your school administrator or the platform operator.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}