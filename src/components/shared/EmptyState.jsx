import React from 'react';

/**
 * EmptyState — consistent empty placeholder for lists, tables, and panels.
 *
 * <EmptyState icon={Users} title="No students yet" message="Add your first student to get started." />
 */
export default function EmptyState({ icon: Icon = undefined, title = undefined, message = undefined, action = null, className = '' }) {
  return (
    <div className={`empty-state ${className}`}>
      {Icon && (
        <div className="empty-state-icon">
          <Icon className="w-6 h-6" />
        </div>
      )}
      {title && <p className="empty-state-title">{title}</p>}
      {message && <p className="empty-state-message">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}