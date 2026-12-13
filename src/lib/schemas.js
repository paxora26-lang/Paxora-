import { z } from 'zod';

export const loginFormSchema = z.object({
  login_id: z.string().trim().min(1, 'Login ID is required').max(200),
  password: z.string().min(1, 'Password is required').max(200),
});

export const platformLoginFormSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').max(200),
  password: z.string().min(1, 'Password is required').max(200),
});

export const passwordResetFormSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').max(200),
});

export const createStaffFormSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').max(200),
  email: z.string().trim().email('Valid email is required'),
  gmail: z.string().trim().email('Valid Gmail required').optional().or(z.literal('')),
  password: z.string().min(6, 'Password must be at least 6 characters').max(200),
});

export const createStudentFormSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').max(200),
  admission_number: z.string().trim().min(2, 'Admission number is required').max(120),
  class_id: z.string().trim().min(1, 'Class is required'),
  section: z.enum(['Primary', 'Junior Secondary', 'Senior Secondary']),
  email: z.string().trim().email('Valid email is required').optional().or(z.literal('')),
  password: z.string().min(6, 'Password must be at least 6 characters').max(200),
});

export const createParentFormSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').max(200),
  email: z.string().trim().email('Valid email is required'),
  gmail: z.string().trim().email('Valid Gmail required').optional().or(z.literal('')),
  phone: z.string().trim().max(40).optional(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(200),
});

export const paymentRecordSchema = z.object({
  amount: z.number().positive('Payment amount must be greater than zero'),
  payment_method: z.enum(['cash', 'bank_transfer', 'online', 'cheque']),
  payment_date: z.string().trim().min(4).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const eNoteFormSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  subject: z.string().trim().min(1, 'Subject is required').max(120),
  section: z.enum(['All', 'Primary', 'Junior Secondary', 'Senior Secondary']).default('All'),
  class_id: z.string().optional().default(''),
  content: z.string().max(100000).optional().default(''),
  file_url: z.string().max(1000).optional().default(''),
  is_published: z.boolean().default(true),
});
