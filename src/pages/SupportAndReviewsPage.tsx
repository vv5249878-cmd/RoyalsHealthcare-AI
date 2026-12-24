import { useEffect, useState, type FormEvent } from 'react';
import { LifeBuoy, MessageSquareQuote, Star } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthUser, HospitalSettings, TicketPriority } from '../lib/types';

interface PublicReview {
  id: number;
  reviewer_name: string;
  doctor_name?: string | null;
  category: string;
  rating: number;
  comment: string;
  admin_reply?: string | null;
  created_at: string;
}

interface SupportAndReviewsPageProps {
  settings: HospitalSettings;
  user: AuthUser | null;
  onNavigate: (path: string) => void;
}

export function SupportAndReviewsPage({
  settings,
  user,
  onNavigate,
}: SupportAndReviewsPageProps) {
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [avgRating, setAvgRating] = useState(0);
  const [totalReviews, setTotalReviews] = useState(0);
  const [loading, setLoading] = useState(true);

  const [contactName, setContactName] = useState(user?.fullName || '');
  const [contactEmail, setContactEmail] = useState(user?.email || '');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('General');
  const [priority, setPriority] = useState<TicketPriority>('Medium');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    apiRequest<{
      reviews: PublicReview[];
      stats: { total: number; avgRating: number };
    }>('/api/public/feedback')
      .then((res) => {
        setReviews(res.reviews);
        setAvgRating(Number(res.stats?.avgRating || 0));
        setTotalReviews(Number(res.stats?.total || 0));
      })
      .catch(() => {
        setReviews([]);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (user) {
      setContactName(user.fullName);
      setContactEmail(user.email);
    }
  }, [user]);

  const handleSubmitTicket = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      const endpoint =
        user?.role === 'patient' ? '/api/patient/tickets' : '/api/public/tickets';
      const body =
        user?.role === 'patient'
          ? { subject, category, priority, description }
          : { contactName, contactEmail, subject, category, priority, description };
      const res = await apiRequest<{ message: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setNotice({ type: 'ok', text: res.message });
      setSubject('');
      setDescription('');
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit support request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-12 space-y-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
            Patient Care & Assistance
          </p>
          <h1 className="font-display text-3xl font-bold text-slate-900 tracking-tight mt-1">
            Helpdesk, Support & Reviews
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Reach the {settings.hospitalName} helpdesk for appointment or billing assistance, or read verified patient feedback.
          </p>
        </div>
        <div className="text-right tabular-nums text-xs text-slate-600 space-y-0.5">
          <p className="font-medium text-slate-900">Emergency: {settings.emergencyPhone}</p>
          {settings.receptionPhone && <p>Reception: {settings.receptionPhone}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        {/* Helpdesk Ticket Form */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6 h-fit space-y-5">
          <div className="flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-sky-700" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Submit a Support Request
            </h2>
          </div>

          {notice && (
            <div
              role="status"
              className={`p-3 rounded-md text-sm border ${
                notice.type === 'ok'
                  ? 'bg-sky-50 border-sky-200 text-sky-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {notice.text}
            </div>
          )}

          <form onSubmit={handleSubmitTicket} className="space-y-4">
            {user?.role !== 'patient' && (
              <>
                <div>
                  <label htmlFor="sup-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Your name
                  </label>
                  <input
                    id="sup-name"
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-sky-600"
                  />
                </div>
                <div>
                  <label htmlFor="sup-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Email address
                  </label>
                  <input
                    id="sup-email"
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-sky-600"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="sup-subject" className="block text-xs font-medium text-slate-700 mb-1">
                Subject
              </label>
              <input
                id="sup-subject"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Rescheduling assistance or billing query"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-sky-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sup-cat" className="block text-xs font-medium text-slate-700 mb-1">
                  Category
                </label>
                <select
                  id="sup-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:border-sky-600"
                >
                  <option value="General">General Inquiry</option>
                  <option value="Appointment">Appointment</option>
                  <option value="Billing">Billing</option>
                  <option value="Room & Admission">Room & Admission</option>
                  <option value="Emergency Desk">Emergency Desk</option>
                  <option value="Technical">Technical</option>
                </select>
              </div>
              <div>
                <label htmlFor="sup-pri" className="block text-xs font-medium text-slate-700 mb-1">
                  Priority
                </label>
                <select
                  id="sup-pri"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TicketPriority)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:border-sky-600"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="sup-desc" className="block text-xs font-medium text-slate-700 mb-1">
                How can we help?
              </label>
              <textarea
                id="sup-desc"
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe your question or issue clearly..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-sky-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md transition-colors"
            >
              {submitting ? 'Submitting Ticket…' : 'Submit Support Ticket'}
            </button>
          </form>

          {!user && (
            <p className="text-xs text-slate-500 border-t border-slate-100 pt-3">
              Registered patients can{' '}
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="text-sky-700 font-medium hover:underline"
              >
                sign in
              </button>{' '}
              to track ticket replies and share reviews directly from their portal.
            </p>
          )}
        </section>

        {/* Public Patient Feedback & Reviews */}
        <section className="lg:col-span-3 space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-6 flex items-center justify-between gap-4">
            <div className="flex items-start gap-2.5 min-w-0">
              <MessageSquareQuote className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Patient Feedback & Reviews
                </h2>
                <p className="text-xs text-slate-500">
                  Published reviews from registered patients (private contact info is never shown).
                </p>
              </div>
            </div>
            <div className="text-right tabular-nums shrink-0">
              <p className="text-2xl font-bold text-slate-900">
                {totalReviews > 0 ? `${avgRating.toFixed(1)} / 5` : '—'}
              </p>
              <p className="text-xs text-slate-500 whitespace-nowrap">{totalReviews} published reviews</p>
            </div>
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500 text-center">
              Loading reviews…
            </div>
          ) : reviews.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-lg p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">No published reviews yet</p>
              <p className="text-xs text-slate-500">
                Registered patients can share feedback about their visits from the Patient Portal after signing in.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {reviews.map((rev) => (
                <article
                  key={rev.id}
                  className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{rev.reviewer_name}</p>
                      <p className="text-xs text-slate-500">
                        {rev.category}
                        {rev.doctor_name ? ` · ${rev.doctor_name}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1" aria-label={`${rev.rating} out of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={`w-4 h-4 ${
                            star <= rev.rating
                              ? 'text-amber-500 fill-amber-500'
                              : 'text-slate-200'
                          }`}
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">{rev.comment}</p>
                  {rev.admin_reply && (
                    <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">Hospital Reply: </span>
                      {rev.admin_reply}
                    </div>
                  )}
                  <p className="text-xs text-slate-400 tabular-nums">
                    {rev.created_at.slice(0, 10)}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
