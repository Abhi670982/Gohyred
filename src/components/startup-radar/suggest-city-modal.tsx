'use client';

import React, { useState } from 'react';
import { MapPin, X, CheckCircle2, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface SuggestCityModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function SuggestCityModal({ isOpen, onClose }: SuggestCityModalProps) {
  const [cityName, setCityName] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityName.trim()) return;

    setSubmitting(true);
    // Simulate submission (no backend required for this UI change)
    await new Promise(resolve => setTimeout(resolve, 800));
    setSubmitting(false);
    setSubmitted(true);
  };

  const handleClose = () => {
    setCityName('');
    setSubmitted(false);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[400px] rounded-2xl p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-2">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <MapPin className="w-4 h-4 text-primary" />
            </div>
            Suggest a City
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground mt-1">
            Help us expand Startup Radar to new cities in India.
          </DialogDescription>
        </DialogHeader>

        {submitted ? (
          <div className="px-6 pb-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
            </div>
            <p className="text-sm font-semibold text-foreground">Thanks for your suggestion!</p>
            <p className="text-xs text-muted-foreground">
              We&apos;ll review <span className="font-medium text-foreground">{cityName}</span> and consider adding it to Startup Radar.
            </p>
            <Button onClick={handleClose} size="sm" className="rounded-xl text-xs">
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="city-name" className="text-xs font-medium">
                City Name
              </Label>
              <Input
                id="city-name"
                value={cityName}
                onChange={(e) => setCityName(e.target.value)}
                placeholder="e.g. Pune, Jaipur, Bangalore..."
                className="rounded-xl text-sm"
                autoFocus
              />
              <p className="text-[10px] text-muted-foreground">
                Enter the name of a city you&apos;d like to see on Startup Radar.
              </p>
            </div>

            <p className="text-[10px] text-muted-foreground leading-relaxed">
              City requests are reviewed by the Gohyred team. Coverage will be added after review and approval.
            </p>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClose}
                className="flex-1 rounded-xl text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!cityName.trim() || submitting}
                className="flex-1 rounded-xl text-xs gap-1"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  'Submit Suggestion'
                )}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
